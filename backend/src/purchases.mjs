import {randomUUID,createHash} from 'node:crypto';
const now=()=>new Date().toISOString();
const fail=(status,message)=>Object.assign(Error(message),{status});
const normalized=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toUpperCase();
export function canPurchase(actor){return actor?.permissions?.includes('purchase.manage')&&actor.permissions.includes('inventory.write');}
function permit(a){if(!canPurchase(a))throw fail(403,'forbidden');}
function str(value,label,max,optional=false){
 if(optional&&(value===null||value===undefined||value===''))return '';
 if(typeof value!=='string'||!value.trim()||value.trim().length>max)throw fail(400,label+' harus diisi, maksimal '+max+' karakter.');
 return value.trim();
}
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const x=fn();db.exec('COMMIT');return x;}catch(e){db.exec('ROLLBACK');throw e;}}
function audit(db,a,action,type,id,data){db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,after_json,created_at) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),a.id,a.role_id,action,type,id,JSON.stringify(data),now());}
export function suppliers(db,actor,q=''){
 permit(actor);const needle=normalized(str(q,'Pencarian',120,true));
 return db.prepare('SELECT id,name,phone,address,created_at FROM suppliers WHERE instr(name_key,?)>0 OR instr(phone,?)>0 ORDER BY name LIMIT 200').all(needle,needle);
}
export function createSupplier(db,actor,input){
 permit(actor);const s={id:randomUUID(),name:str(input?.name,'Nama supplier',120),phone:str(input?.phone,'Telepon',50,true),address:str(input?.address,'Alamat',240,true)};
 return tx(db,()=>{if(db.prepare('SELECT 1 FROM suppliers WHERE name_key=?').get(normalized(s.name)))throw fail(409,'Nama supplier sudah digunakan.');
  db.prepare('INSERT INTO suppliers VALUES(?,?,?,?,?,?,?)').run(s.id,s.name,normalized(s.name),s.phone,s.address,actor.id,now());
  audit(db,actor,'supplier.created','supplier',s.id,{name:s.name});return s;
 });
}
export function createPurchase(db,actor,input){
 permit(actor);
 const supplierId=str(input?.supplierId,'Supplier',100),invoice=str(input?.invoice,'Nomor nota supplier',80,true),note=str(input?.note,'Catatan',120,true),requestId=str(input?.requestId,'ID permintaan',100);
 if(!Array.isArray(input?.items)||!input.items.length||input.items.length>50)throw fail(400,'Penerimaan harus berisi 1–50 varian.');
 const items=input.items.map(i=>{
  const variantId=str(i?.variantId,'Varian',100),quantity=i?.quantity,unitCost=i?.unitCost;
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000000)throw fail(400,'Jumlah harus 1–1.000.000 unit.');
  if(!Number.isSafeInteger(unitCost)||unitCost<0||unitCost>1000000000)throw fail(400,'Harga modal aktual harus bilangan rupiah 0–1 miliar.');
  return {variantId,quantity,unitCost};
 }).sort((a,b)=>a.variantId.localeCompare(b.variantId));
 if(new Set(items.map(i=>i.variantId)).size!==items.length)throw fail(400,'Varian ganda dalam satu penerimaan.');
 const total=items.reduce((sum,i)=>sum+i.quantity*i.unitCost,0);
 if(!Number.isSafeInteger(total))throw fail(400,'Total pembelian terlalu besar.');
 const requestHash=createHash('sha256').update(JSON.stringify({supplierId,invoice,note,items})).digest('hex');
 return tx(db,()=>{
  const previous=db.prepare('SELECT id,created_by,request_hash,total FROM purchases WHERE request_id=?').get(requestId);
  if(previous){if(previous.created_by!==actor.id||previous.request_hash!==requestHash)throw fail(409,'ID penerimaan sudah digunakan untuk data lain.');return {id:previous.id,total:previous.total,duplicate:true,faktur_no:db.prepare("SELECT printf('CBB%08d',id) AS no FROM purchase_faktur_codes WHERE purchase_id=?").get(previous.id).no};}
  if(!db.prepare('SELECT 1 FROM suppliers WHERE id=?').get(supplierId))throw fail(404,'Supplier tidak ditemukan.');
  if(invoice&&db.prepare('SELECT 1 FROM purchases WHERE supplier_id=? AND invoice_key=?').get(supplierId,normalized(invoice)))throw fail(409,'Nomor nota supplier sudah dicatat.');
  const id=randomUUID(),stamp=now();
  db.prepare('INSERT INTO purchases VALUES(?,?,?,?,?,?,?,?,?,?)').run(id,supplierId,invoice,normalized(invoice),note,total,requestId,requestHash,actor.id,stamp);
  for(const [n,item] of items.entries()){
   if(!db.prepare('SELECT 1 FROM active_variants WHERE id=?').get(item.variantId))throw fail(404,'Varian tidak ditemukan; seluruh penerimaan dibatalkan.');
   const movementId=randomUUID();
   db.prepare('INSERT INTO stock_movements VALUES(?,?,?,?,?,?,?,?)').run(movementId,item.variantId,'RECEIPT',item.quantity,'Pembelian '+(invoice||id), 'purchase:'+id+':'+n,actor.id,stamp);
   const itemId=randomUUID();db.prepare('INSERT INTO purchase_items VALUES(?,?,?,?,?,?)').run(itemId,id,item.variantId,item.quantity,item.unitCost,movementId);
   db.prepare('INSERT INTO purchase_faktur_items SELECT ?,p.name,v.sku,v.barcode,v.color,v.size FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.id=?').run(itemId,item.variantId);
  }
  audit(db,actor,'purchase.received','purchase',id,{supplier_id:supplierId,invoice,total,variants:items.length,units:items.reduce((s,i)=>s+i.quantity,0)});
  db.prepare('INSERT INTO purchase_faktur_codes(purchase_id) VALUES(?)').run(id);
  return {id,total,duplicate:false,faktur_no:db.prepare("SELECT printf('CBB%08d',id) AS no FROM purchase_faktur_codes WHERE purchase_id=?").get(id).no};
 });
}
export function purchaseHistory(db,actor,q=''){
 permit(actor);const needle=normalized(str(q,'Pencarian',120,true));
 return db.prepare("SELECT p.id,p.invoice,p.note,p.total,p.created_at,printf('CBB%08d',c.id) AS faktur_no,s.name AS supplier,u.username AS actor,(SELECT COUNT(*) FROM purchase_items i WHERE i.purchase_id=p.id) AS variants,(SELECT SUM(quantity) FROM purchase_items i WHERE i.purchase_id=p.id) AS units FROM purchases p JOIN purchase_faktur_codes c ON c.purchase_id=p.id JOIN suppliers s ON s.id=p.supplier_id JOIN users u ON u.id=p.created_by WHERE instr(s.name_key,?)>0 OR instr(p.invoice_key,?)>0 OR instr(printf('CBB%08d',c.id),?)>0 ORDER BY p.created_at DESC,p.id LIMIT 100").all(needle,needle,needle);
}
export function purchaseDetail(db,actor,id){
 permit(actor);id=str(id,'ID pembelian',100);
 const header=db.prepare("SELECT p.id,p.invoice,p.note,p.total,p.created_at,printf('CBB%08d',c.id) AS faktur_no,s.name AS supplier,u.username AS actor FROM purchases p JOIN purchase_faktur_codes c ON c.purchase_id=p.id JOIN suppliers s ON s.id=p.supplier_id JOIN users u ON u.id=p.created_by WHERE p.id=?").get(id);
 if(!header)throw fail(404,'Pembelian tidak ditemukan.');
 const items=db.prepare('SELECT i.quantity,i.unit_cost,v.sku,v.color,v.size,v.name FROM purchase_items i JOIN purchase_faktur_items v ON v.purchase_item_id=i.id WHERE i.purchase_id=? ORDER BY v.sku').all(id);
 return {header,items};
}
