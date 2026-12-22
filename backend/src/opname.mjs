import {randomUUID,createHash} from 'node:crypto';
import {reservedQuantity} from './holds.mjs';
import {catalog} from './inventory.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
const now=()=>new Date().toISOString();
const submit=a=>['STOKER','ADMIN','SUPERADMIN'].includes(a?.role_id)&&a.permissions?.includes('opname.submit');
const approve=a=>['ADMIN','SUPERADMIN'].includes(a?.role_id)&&a.permissions?.includes('opname.approve');
function permit(a){if(!submit(a))throw fail(403,'forbidden');}
function str(x,label,max=200){if(typeof x!=='string'||!x.trim()||x.trim().length>max)throw fail(400,label+' wajib, maksimal '+max+' karakter.');return x.trim();}
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}}
function audit(db,a,action,id,data,note){db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(randomUUID(),a.id,a.role_id,action,'stock_opname',id,JSON.stringify(data),note,now());}
function snapshot(db,id){
 const v=db.prepare(`SELECT v.id,p.name,v.sku,v.barcode,v.color,v.size,s.quantity,
 (SELECT COUNT(*) FROM stock_movements m WHERE m.variant_id=v.id) movements,
 (SELECT COUNT(*) FROM stock_corrections c WHERE c.variant_id=v.id) corrections,
 (SELECT COUNT(*) FROM pos_sale_items t WHERE t.variant_id=v.id) sales,
 (SELECT COUNT(*) FROM sale_returns sr JOIN sale_return_settlements ss ON ss.return_id=sr.id WHERE sr.variant_id=v.id OR sr.replacement_id=v.id) returns
 FROM active_variants v JOIN active_products p ON p.id=v.product_id JOIN inventory_stock s ON s.variant_id=v.id WHERE v.id=?`).get(id);
 if(!v||v.quantity<0)throw fail(409,'Varian tidak aktif atau stok tidak konsisten. Periksa data barang.');
 const hash=createHash('sha256').update(JSON.stringify(v)).digest('hex');
 return {id:v.id,label:v.name+' / '+v.color+' / '+v.size,sku:v.sku,barcode:v.barcode,expected:v.quantity,snapshot:hash,reserved:reservedQuantity(db,id)};
}
export function searchOpname(db,a,q){permit(a);q=str(q,'Pencarian',120);return catalog(db,a,q).variants.slice(0,40).map(v=>snapshot(db,v.id));}
export function listOpname(db,a){permit(a);
 const rows=db.prepare(`SELECT o.id,o.created_at,o.note,o.state,o.decided_at,o.decision_note,u.username AS creator,d.username AS reviewer,
 (SELECT count(*) FROM stock_opname_items i WHERE i.opname_id=o.id) AS variants,
 (SELECT count(*) FROM stock_opname_items i WHERE i.opname_id=o.id AND i.counted<>i.expected) AS differences
 FROM stock_opnames o JOIN users u ON u.id=o.created_by LEFT JOIN users d ON d.id=o.decided_by
 WHERE (?=1 OR o.created_by=?) ORDER BY (o.state='PENDING') DESC,o.created_at DESC LIMIT 100`).all(Number(approve(a)),a.id);
 return rows;
}
function visible(db,a,id){const o=db.prepare('SELECT * FROM stock_opnames WHERE id=?').get(id);if(!o||(!approve(a)&&o.created_by!==a.id))throw fail(404,'Opname tidak ditemukan.');return o;}
export function detailOpname(db,a,id){permit(a);id=str(id,'ID',100);const o=visible(db,a,id);
 const items=db.prepare('SELECT variant_id,label,sku,barcode,expected,counted FROM stock_opname_items WHERE opname_id=? ORDER BY label,sku').all(id).map(i=>({...i,delta:i.counted-i.expected}));
 return {id:o.id,state:o.state,note:o.note,created_at:o.created_at,decided_at:o.decided_at,decision_note:o.decision_note,canApprove:approve(a)&&o.state==='PENDING',canCancel:o.created_by===a.id&&o.state==='PENDING',items};
}
export function submitOpname(db,a,input){permit(a);const id=str(input?.id,'ID',100),note=str(input?.note,'Catatan');
 if(!Array.isArray(input?.items)||!input.items.length||input.items.length>30)throw fail(400,'Pilih 1–30 varian per opname.');
 const items=input.items.map(i=>{if(!Number.isSafeInteger(i?.counted)||i.counted<0||i.counted>1000000000||typeof i.snapshot!=='string'||!/^[a-f0-9]{64}$/.test(i.snapshot))throw fail(400,'Jumlah fisik atau snapshot tidak valid.');return {variantId:str(i.variantId,'Varian',100),counted:i.counted,snapshot:i.snapshot};}).sort((x,y)=>x.variantId.localeCompare(y.variantId));
 if(new Set(items.map(i=>i.variantId)).size!==items.length)throw fail(400,'Varian ganda.');
 const key=JSON.stringify({note,items});
 return tx(db,()=>{const old=db.prepare('SELECT * FROM stock_opnames WHERE id=?').get(id);
 if(old){if(old.created_by!==a.id||old.request_json!==key)throw fail(409,'ID opname sudah digunakan.');return detailOpname(db,a,id);}
 const values=items.map(i=>{const v=snapshot(db,i.variantId);if(v.snapshot!==i.snapshot)throw fail(409,'Stok atau identitas berubah: '+v.label+'. Hitung ulang.');return {...v,counted:i.counted};});
 db.prepare("INSERT INTO stock_opnames(id,created_by,created_at,note,state,request_json) VALUES(?,?,?,?,'PENDING',?)").run(id,a.id,now(),note,key);
 for(const v of values)db.prepare('INSERT INTO stock_opname_items VALUES(?,?,?,?,?,?,?,?)').run(id,v.id,v.label,v.sku,v.barcode,v.expected,v.counted,v.snapshot);
 audit(db,a,'inventory.opname.submitted',id,{items:values.length},note);return detailOpname(db,a,id);});
}
export function decideOpname(db,a,input){permit(a);const id=str(input?.id,'ID',100),note=str(input?.note,'Alasan keputusan'),action=input?.action;
 if(!['APPROVED','REJECTED','CANCELLED'].includes(action))throw fail(400,'Keputusan tidak valid.');
 if(action!=='CANCELLED'&&!approve(a))throw fail(403,'forbidden');
 return tx(db,()=>{const o=visible(db,a,id);if(action==='CANCELLED'&&o.created_by!==a.id)throw fail(403,'Hanya pembuat dapat membatalkan.');
 if(o.state===action&&o.decided_by===a.id&&o.decision_note===note)return detailOpname(db,a,id);
 if(o.state!=='PENDING')throw fail(409,'Opname sudah diputuskan.');
 if(action==='APPROVED'){
 const items=db.prepare('SELECT * FROM stock_opname_items WHERE opname_id=?').all(id);
 for(const i of items){const v=snapshot(db,i.variant_id);if(v.snapshot!==i.snapshot)throw fail(409,'Stok/identitas berubah: '+v.label+'. Tolak dan lakukan opname baru.');if(i.counted<v.reserved)throw fail(409,'Stok fisik kurang dari reservasi aktif: '+v.label+'. Selesaikan hold dahulu.');}
 for(const i of items){if(i.counted===i.expected)continue;const cid=randomUUID(),reason='Opname '+id+' — '+note;
 db.prepare('INSERT INTO stock_corrections VALUES(?,?,?,?,?,?,?,?,?)').run(cid,i.variant_id,i.expected,i.counted,i.counted-i.expected,reason,'opname:'+id+':'+i.variant_id,a.id,now());
 db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),a.id,a.role_id,'inventory.stock.corrected','variant',i.variant_id,JSON.stringify({quantity:i.expected}),JSON.stringify({quantity:i.counted,correction_id:cid,opname_id:id}),reason,now());}
 }
 db.prepare('UPDATE stock_opnames SET state=?,decided_by=?,decided_at=?,decision_note=? WHERE id=?').run(action,a.id,now(),note,id);
 audit(db,a,'inventory.opname.'+action.toLowerCase(),id,{state:action},note);return detailOpname(db,a,id);});
}
