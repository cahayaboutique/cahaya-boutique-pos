import {drawerSummary} from './cash-drawer.mjs';
import {reservedQuantity,liveHold,completeHold} from './holds.mjs';
import {randomUUID} from 'node:crypto';
const fail=(status,message)=>Object.assign(Error(message),{status});
const now=()=>new Date().toISOString();
function permit(actor){if(!actor?.permissions?.includes('pos.sell'))throw fail(403,'forbidden');}
function str(v,label,max=100){if(typeof v!=='string'||!v.trim()||v.trim().length>max)throw fail(400,label+' tidak valid.');return v.trim();}
function amt(v,label,max=1000000000,min=0){if(!Number.isSafeInteger(v)||v<min||v>max)throw fail(400,label+' tidak valid.');return v;}
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}
function audit(db,actor,action,type,id,data){db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,after_json,created_at) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),actor.id,actor.role_id,action,type,id,JSON.stringify(data),now());}
function enqueue(db,type,id,op,version,data){db.prepare('INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),type+':'+id+':'+version,type,id,op,version,JSON.stringify(data),now());}
const methods=['CASH','QRIS','TRANSFER','DEBIT','CREDIT'];
function currentShift(db,actor){
 const shift=db.prepare('SELECT * FROM cash_shifts WHERE cashier_id=? AND closed_at IS NULL').get(actor.id);
 if(!shift)return null;
 const s=db.prepare('SELECT COUNT(*) AS transactions,COALESCE(SUM(total),0) AS sales FROM pos_sales WHERE shift_id=?').get(shift.id);
 const breakdown=Object.fromEntries(methods.map(m=>[m,0]));
 for(const p of db.prepare('SELECT p.method,SUM(p.amount) AS amount FROM pos_payments p JOIN pos_sales s ON s.id=p.sale_id WHERE s.shift_id=? GROUP BY p.method').all(shift.id))breakdown[p.method]=p.amount;
 for(const p of db.prepare("SELECT method,SUM(difference) AS amount FROM sale_return_settlements WHERE shift_id=? GROUP BY method").all(shift.id)){breakdown[p.method]+=p.amount;s.sales+=p.amount;}
 const operational_date=db.prepare("SELECT date(?,'+7 hours') AS day").get(shift.opened_at).day;
 const drawer=drawerSummary(db,shift.id);
 return {...shift,...s,operational_date,breakdown,drawer,expected_cash:shift.opening_cash+breakdown.CASH+drawer.cash_in-drawer.cash_out-drawer.deposits};
}
export function shiftStatus(db,actor){permit(actor);return {shift:currentShift(db,actor),server_time:now()};}
export function openShift(db,actor,input){permit(actor);const opening=amt(input?.openingCash,'Modal awal');
 return tx(db,()=>{const existing=currentShift(db,actor);if(existing){if(existing.opening_cash!==opening)throw fail(409,'Shift sudah terbuka.');return existing;}
 const id=randomUUID(),at=now();db.prepare('INSERT INTO cash_shifts(id,cashier_id,opened_at,opening_cash) VALUES(?,?,?,?)').run(id,actor.id,at,opening);
 const shift=currentShift(db,actor);audit(db,actor,'pos.shift.opened','cash_shift',id,shift);enqueue(db,'cash_shift',id,'open',1,shift);return shift;});
}
export function closeShift(db,actor,input){permit(actor);const counted=amt(input?.countedCash,'Uang fisik',Number.MAX_SAFE_INTEGER),id=str(input?.shiftId,'Shift');
 return tx(db,()=>{const saved=db.prepare('SELECT * FROM cash_shifts WHERE id=? AND cashier_id=?').get(id,actor.id);if(saved?.closed_at){if(saved.counted_cash!==counted)throw fail(409,'Shift sudah ditutup.');return {...saved,difference:saved.counted_cash-saved.expected_cash};}
 const s=currentShift(db,actor);if(!s||s.id!==id)throw fail(409,'Shift tidak aktif.');
 if(db.prepare("SELECT 1 FROM pos_holds WHERE shift_id=? AND state='HELD' AND expires_at>? LIMIT 1").get(id,now()))throw fail(409,'Selesaikan atau batalkan transaksi tahan aktif sebelum tutup shift.');
 const closed=now();db.prepare('UPDATE cash_shifts SET closed_at=?,counted_cash=?,expected_cash=? WHERE id=?').run(closed,counted,s.expected_cash,id);
 const result={...s,closed_at:closed,counted_cash:counted,difference:counted-s.expected_cash};audit(db,actor,'pos.shift.closed','cash_shift',id,result);enqueue(db,'cash_shift',id,'close',2,result);return result;});
}
export function scanProduct(db,actor,barcode,holdId=null){permit(actor);const code=str(barcode,'Barcode',64);
 const v=db.prepare('SELECT v.id,p.name,v.sku,v.barcode,v.color,v.size,v.price,s.quantity FROM active_variants v JOIN active_products p ON p.id=v.product_id JOIN inventory_stock s ON s.variant_id=v.id WHERE v.barcode=? COLLATE NOCASE').get(code);
 if(!v)throw fail(404,'Barcode tidak ditemukan atau tidak aktif.');if(holdId)liveHold(db,actor,holdId);const reserved=reservedQuantity(db,v.id,holdId);return {...v,physicalQuantity:v.quantity,reserved,quantity:v.quantity-reserved};
}
function receipt(db,id){
 const data=db.prepare("SELECT s.id,s.receipt_no,s.cashier_id,s.shift_id,s.created_at,s.total,s.paid,s.change_due,p.method,p.reference,(c.prefix||substr('00000000'||c.id,-8)) AS receipt_barcode FROM pos_sales s JOIN pos_payments p ON p.sale_id=s.id JOIN pos_receipt_codes c ON c.sale_id=s.id WHERE s.id=?").get(id);
 const items=db.prepare('SELECT variant_id,name,sku,barcode,color,size,quantity,unit_price,subtotal FROM pos_sale_items WHERE sale_id=? ORDER BY name,sku').all(id);
 return {...data,items};
}
export function checkout(db,actor,input){
 permit(actor);
 const requestId=str(input?.requestId,'ID transaksi'),shiftId=str(input?.shiftId,'Shift'),paid=amt(input?.paid,'Uang diterima',Number.MAX_SAFE_INTEGER);
 const method=input?.method??'CASH';
 if(!methods.includes(method))throw fail(400,'Metode pembayaran tidak valid.');
 let reference=null;
 if(method!=='CASH'){
  if(input?.confirmed!==true)throw fail(400,'Konfirmasi pembayaran dari penyedia terlebih dahulu.');
  reference=str(input?.reference,'Referensi pembayaran',100);
  if(['DEBIT','CREDIT'].includes(method)&&/^[0-9 -]{13,25}$/.test(reference)&&reference.replace(/[^0-9]/g,'').length>=13&&reference.replace(/[^0-9]/g,'').length<=19)throw fail(400,'Gunakan referensi transaksi, bukan nomor kartu.');
 }
 if(!Array.isArray(input?.items)||input.items.length<1||input.items.length>60)throw fail(400,'Keranjang harus 1–60 varian.');
 const items=input.items.map(x=>({variantId:str(x?.variantId,'Varian'),quantity:amt(x?.quantity,'Jumlah',1000000,1),price:amt(x?.price,'Harga')}));
 if(new Set(items.map(x=>x.variantId)).size!==items.length)throw fail(400,'Varian ganda dalam keranjang.');
 items.sort((a,b)=>a.variantId.localeCompare(b.variantId));
 const holdId=input?.holdId?str(input.holdId,'Hold'):null;const request=method==='CASH'?{shiftId,paid,items}:{shiftId,paid,items,method,reference};if(holdId)request.holdId=holdId;const key=JSON.stringify(request);
 return tx(db,()=>{
  const existing=db.prepare('SELECT id,cashier_id,request_json FROM pos_sales WHERE request_id=?').get(requestId);
  if(existing){if(existing.cashier_id!==actor.id||existing.request_json!==key)throw fail(409,'ID transaksi telah digunakan.');return receipt(db,existing.id);}
  const shift=currentShift(db,actor);if(!shift||shift.id!==shiftId)throw fail(409,'Buka shift terlebih dahulu.');
  if(holdId)liveHold(db,actor,holdId,shiftId);
  const lines=[];let total=0;
  for(const item of items){
   const v=db.prepare('SELECT v.id,p.name,v.sku,v.barcode,v.color,v.size,v.price,v.cost,s.quantity FROM active_variants v JOIN active_products p ON p.id=v.product_id JOIN inventory_stock s ON s.variant_id=v.id WHERE v.id=?').get(item.variantId);
   if(!v||v.quantity-reservedQuantity(db,item.variantId,holdId)<item.quantity)throw fail(409,'Stok tidak cukup atau varian tidak aktif: '+(v?.name??item.variantId));
   if(v.price!==item.price)throw fail(409,'Harga berubah: '+v.name+'. Hapus dan scan ulang barang.');
   const subtotal=v.price*item.quantity;total+=subtotal;if(!Number.isSafeInteger(total))throw fail(400,'Total terlalu besar.');
   lines.push({...v,quantity:item.quantity,subtotal});
  }
  if(paid<total)throw fail(400,'Uang diterima kurang.');
  if(method!=='CASH'&&paid!==total)throw fail(400,'Nominal non-tunai harus sama dengan total tagihan.');
  if(method!=='CASH'&&db.prepare('SELECT 1 FROM pos_payments WHERE method=? AND reference=? COLLATE NOCASE UNION ALL SELECT 1 FROM sale_return_settlements WHERE method=? AND reference=? COLLATE NOCASE').get(method,reference,method,reference))throw fail(409,'Referensi pembayaran sudah tercatat.');
  const id=randomUUID(),at=now(),number='CB-'+at.slice(0,10).replaceAll('-','')+'-'+id.toUpperCase();
  db.prepare('INSERT INTO pos_sales VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,number,requestId,key,actor.id,shift.id,at,total,paid,paid-total);
  for(const v of lines)db.prepare('INSERT INTO pos_sale_items VALUES(?,?,?,?,?,?,?,?,?,?,?)').run(id,v.id,v.name,v.sku,v.barcode,v.color,v.size,v.quantity,v.price,v.cost,v.subtotal);
  db.prepare('INSERT INTO pos_payments VALUES(?,?,?,?,?,?)').run(id,method,total,reference,actor.id,at);
  db.prepare("INSERT INTO pos_receipt_codes(sale_id,prefix) VALUES(?,'CBJ')").run(id);
  if(holdId)completeHold(db,actor,holdId,id);
  const result=receipt(db,id);
  audit(db,actor,'pos.sale.completed','sale',id,{receipt_no:number,total,shift_id:shift.id,method});
  enqueue(db,'sale',id,'create',1,{...result,items:lines.map(v=>({...v,variant_id:v.id,unit_price:v.price,unit_cost:v.cost}))});
  return result;
 });
}
