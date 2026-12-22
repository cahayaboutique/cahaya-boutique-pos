import {randomUUID} from 'node:crypto';
const fail=(status,message)=>Object.assign(Error(message),{status});
const now=()=>new Date().toISOString();
const ttl=30*60*1000;
const str=(v,label)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>100)throw fail(400,label+' tidak valid.');return v.trim();};
function permit(a){if(!a?.permissions?.includes('pos.sell')||a.role_id!=='KASIR')throw fail(403,'forbidden');}
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}}
function audit(db,a,action,id,data){db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,after_json,created_at) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),a.id,a.role_id,action,'pos_hold',id,JSON.stringify(data),now());}
export function reservedQuantity(db,id,except=null){return db.prepare('SELECT COALESCE(SUM(quantity),0) AS n FROM active_stock_reservations WHERE variant_id=? AND (? IS NULL OR hold_id<>?)').get(id,except,except).n;}
export function liveHold(db,a,id,shiftId=null){
 const row=db.prepare("SELECT h.* FROM pos_holds h JOIN cash_shifts sh ON sh.id=h.shift_id WHERE h.id=? AND h.cashier_id=? AND h.state='HELD' AND h.expires_at>? AND sh.closed_at IS NULL").get(id,a.id,now());
 if(!row||(shiftId&&row.shift_id!==shiftId))throw fail(409,'Transaksi tahan tidak aktif, kedaluwarsa, atau bukan milik shift Anda.');
 return row;
}
export function holdList(db,a){permit(a);return db.prepare("SELECT h.id,h.created_at,h.expires_at,(h.expires_at<=?) AS expired,COUNT(i.variant_id) AS variants,SUM(i.quantity) AS units,SUM(i.price*i.quantity) AS total FROM pos_holds h JOIN pos_hold_items i ON i.hold_id=h.id JOIN cash_shifts sh ON sh.id=h.shift_id WHERE h.cashier_id=? AND h.state='HELD' AND sh.closed_at IS NULL GROUP BY h.id ORDER BY h.created_at DESC LIMIT 100").all(now(),a.id);}
function linesFor(db,id,except){return db.prepare('SELECT i.variant_id AS id,i.quantity AS count,i.price AS savedPrice,v.price,p.name,v.sku,v.barcode,v.color,v.size,s.quantity FROM pos_hold_items i JOIN active_variants v ON v.id=i.variant_id JOIN active_products p ON p.id=v.product_id JOIN inventory_stock s ON s.variant_id=v.id WHERE i.hold_id=? ORDER BY p.name,v.sku').all(id).map(x=>({...x,quantity:x.quantity-reservedQuantity(db,x.id,except)}));}
export function resumeHold(db,a,id){permit(a);id=str(id,'Hold');const h=liveHold(db,a,id);const items=linesFor(db,id,id);if(items.length!==db.prepare('SELECT count(*) AS n FROM pos_hold_items WHERE hold_id=?').get(id).n||items.some(x=>x.count>x.quantity))throw fail(409,'Barang ditahan sudah tidak tersedia. Batalkan hold dan periksa stok.');return {id:h.id,expires_at:h.expires_at,items,priceChanged:items.some(x=>x.price!==x.savedPrice)};}
export function saveHold(db,a,input){permit(a);
 const id=str(input?.id,'ID hold'),shiftId=str(input?.shiftId,'Shift'),previous=input?.previousId?str(input.previousId,'Hold sebelumnya'):null;
 if(previous===id)throw fail(400,'ID hold harus baru.');
 if(!Array.isArray(input?.items)||!input.items.length||input.items.length>60)throw fail(400,'Keranjang harus 1–60 varian.');
 const items=input.items.map(x=>{if(!Number.isSafeInteger(x.quantity)||x.quantity<1||x.quantity>1000000||!Number.isSafeInteger(x.price)||x.price<0||x.price>1000000000)throw fail(400,'Harga atau jumlah tidak valid.');return {variantId:str(x.variantId,'Varian'),quantity:x.quantity,price:x.price};}).sort((a,b)=>a.variantId.localeCompare(b.variantId));
 if(new Set(items.map(x=>x.variantId)).size!==items.length)throw fail(400,'Varian ganda.');
 const key=JSON.stringify({shiftId,previous,items});
 return tx(db,()=>{
 const old=db.prepare('SELECT * FROM pos_holds WHERE id=?').get(id);
 if(old){if(old.cashier_id!==a.id||old.request_json!==key)throw fail(409,'ID hold sudah digunakan.');return {id,expires_at:old.expires_at,state:old.state==='HELD'&&old.expires_at<=now()?'EXPIRED':old.state};}
 if(!db.prepare('SELECT 1 FROM cash_shifts WHERE id=? AND cashier_id=? AND closed_at IS NULL').get(shiftId,a.id))throw fail(409,'Buka shift terlebih dahulu.');
 if(previous)liveHold(db,a,previous,shiftId);
 const count=db.prepare("SELECT count(*) AS n FROM pos_holds WHERE shift_id=? AND state='HELD' AND expires_at>?").get(shiftId,now()).n;
 if(count>=20&&!previous)throw fail(409,'Maksimal 20 transaksi tahan aktif per shift.');
 for(const i of items){const v=db.prepare('SELECT v.price,s.quantity,p.name FROM active_variants v JOIN inventory_stock s ON s.variant_id=v.id JOIN active_products p ON p.id=v.product_id WHERE v.id=?').get(i.variantId);if(!v||v.quantity-reservedQuantity(db,i.variantId,previous)<i.quantity)throw fail(409,'Stok tersedia tidak cukup: '+(v?.name??i.variantId));if(v.price!==i.price)throw fail(409,'Harga berubah. Scan ulang barang.');}
 const at=now(),expiry=new Date(Date.parse(at)+ttl).toISOString();
 if(previous){db.prepare("UPDATE pos_holds SET state='CANCELLED',ended_at=? WHERE id=?").run(at,previous);audit(db,a,'pos.hold.replaced',previous,{replacement:id});}
 db.prepare("INSERT INTO pos_holds(id,cashier_id,shift_id,created_at,expires_at,state,request_json) VALUES(?,?,?,?,?,'HELD',?)").run(id,a.id,shiftId,at,expiry,key);
 for(const i of items)db.prepare('INSERT INTO pos_hold_items VALUES(?,?,?,?)').run(id,i.variantId,i.quantity,i.price);
 audit(db,a,'pos.hold.created',id,{expires_at:expiry,items});return {id,expires_at:expiry,state:'HELD'};
 });
}
export function cancelHold(db,a,id){permit(a);id=str(id,'Hold');return tx(db,()=>{const row=db.prepare('SELECT * FROM pos_holds WHERE id=? AND cashier_id=?').get(id,a.id);if(!row)throw fail(404,'Hold tidak ditemukan.');if(row.state==='CANCELLED')return {id,state:'CANCELLED'};if(row.state!=='HELD')throw fail(409,'Hold sudah selesai.');db.prepare("UPDATE pos_holds SET state='CANCELLED',ended_at=? WHERE id=?").run(now(),id);audit(db,a,'pos.hold.cancelled',id,{});return {id,state:'CANCELLED'};});}
export function completeHold(db,a,id,saleId){db.prepare("UPDATE pos_holds SET state='COMPLETED',ended_at=?,sale_id=? WHERE id=?").run(now(),saleId,id);audit(db,a,'pos.hold.completed',id,{saleId});}
