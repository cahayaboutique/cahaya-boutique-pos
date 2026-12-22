import {reservedQuantity} from './holds.mjs';
import {randomUUID} from 'node:crypto';
const fail=(status,message)=>Object.assign(Error(message),{status});
const now=()=>new Date().toISOString();
const key=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toUpperCase();
export function canManageInventory(actor){return ['ADMIN','SUPERADMIN'].includes(actor?.role_id)&&actor.permissions?.includes('inventory.manage');}
function permit(actor){if(!canManageInventory(actor))throw fail(403,'forbidden');}
function str(s,label,max){if(typeof s!=='string'||!s.trim()||s.trim().length>max)throw fail(400,label+' wajib, maksimal '+max+' karakter.');return s.trim();}
function amount(n,label,max=1000000000){if(!Number.isSafeInteger(n)||n<0||n>max)throw fail(400,label+' tidak valid.');return n;}
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}
function audit(db,actor,action,type,id,before,after,reason){db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),actor.id,actor.role_id,action,type,id,JSON.stringify(before),JSON.stringify(after),reason,now());}
export function editProduct(db,actor,input){
 permit(actor);const id=str(input?.id,'Produk',100),name=str(input?.name,'Nama',120),category=str(input?.category,'Kategori',80),reason=str(input?.reason,'Alasan',200);
 return tx(db,()=>{
  const old=db.prepare('SELECT id,code,name,category FROM active_products WHERE id=?').get(id);
  if(!old)throw fail(404,'Produk aktif tidak ditemukan.');
  if(db.prepare('SELECT 1 FROM products WHERE name_key=? AND id<>?').get(key(name),id))throw fail(409,'Nama produk sudah digunakan.');
  const next={...old,name,category};db.prepare('UPDATE products SET name=?,name_key=?,category=? WHERE id=?').run(name,key(name),category,id);
  audit(db,actor,'inventory.product.edited','product',id,old,next,reason);return next;
 });
}
export function editVariant(db,actor,input){
 permit(actor);const id=str(input?.id,'Varian',100),color=str(input?.color,'Warna',60),size=str(input?.size,'Ukuran',40),cost=amount(input?.cost,'Harga modal'),price=amount(input?.price,'Harga jual'),reason=str(input?.reason,'Alasan',200);
 return tx(db,()=>{
  const old=db.prepare('SELECT id,product_id,sku,barcode,color,size,cost,price FROM active_variants WHERE id=?').get(id);
  if(!old)throw fail(404,'Varian aktif tidak ditemukan.');
  if(db.prepare('SELECT 1 FROM product_variants WHERE product_id=? AND color_key=? AND size_key=? AND id<>?').get(old.product_id,key(color),key(size),id))throw fail(409,'Kombinasi warna dan ukuran sudah ada.');
  const next={...old,color,size,cost,price};
  db.prepare('UPDATE product_variants SET color=?,size=?,color_key=?,size_key=?,cost=?,price=? WHERE id=?').run(color,size,key(color),key(size),cost,price,id);
  audit(db,actor,'inventory.variant.edited','variant',id,old,next,reason);return next;
 });
}
export function correctStock(db,actor,input){
 permit(actor);const id=str(input?.id,'Varian',100),reason=str(input?.reason,'Alasan',200),requestId=str(input?.requestId,'ID permintaan',100),expected=amount(input?.expected,'Stok sebelumnya',Number.MAX_SAFE_INTEGER),target=amount(input?.target,'Stok baru',Number.MAX_SAFE_INTEGER);
 return tx(db,()=>{
  const prev=db.prepare('SELECT id,variant_id,before_quantity,after_quantity,reason,created_by FROM stock_corrections WHERE request_id=?').get(requestId);
  if(prev){if(prev.variant_id!==id||prev.before_quantity!==expected||prev.after_quantity!==target||prev.reason!==reason||prev.created_by!==actor.id)throw fail(409,'ID koreksi sudah digunakan.');return {id:prev.id,duplicate:true,quantity:target};}
  const row=db.prepare('SELECT s.quantity FROM active_variants v JOIN inventory_stock s ON s.variant_id=v.id WHERE v.id=?').get(id);
  if(!row)throw fail(404,'Varian aktif tidak ditemukan.');
  if(row.quantity!==expected)throw fail(409,'Stok sudah berubah. Muat ulang dan periksa stok aktual.');
  if(target<reservedQuantity(db,id))throw fail(409,'Stok baru tidak boleh kurang dari reservasi aktif. Selesaikan atau batalkan hold dahulu.');
  if(expected===target)throw fail(400,'Stok baru sama dengan stok sebelumnya.');
  const correctionId=randomUUID();db.prepare('INSERT INTO stock_corrections VALUES(?,?,?,?,?,?,?,?,?)').run(correctionId,id,expected,target,target-expected,reason,requestId,actor.id,now());
  audit(db,actor,'inventory.stock.corrected','variant',id,{quantity:expected},{quantity:target,correction_id:correctionId},reason);
  return {id:correctionId,duplicate:false,quantity:target};
 });
}
export function setArchive(db,actor,input){
 permit(actor);const id=str(input?.id,'ID',100),kind=input?.kind,archived=input?.archived,reason=str(input?.reason,'Alasan',200);
 if(!['product','variant'].includes(kind)||typeof archived!=='boolean')throw fail(400,'Jenis atau tindakan tidak valid.');
 const isProduct=kind==='product',table=isProduct?'product_archives':'variant_archives',column=isProduct?'product_id':'variant_id';
 return tx(db,()=>{
  const row=db.prepare(isProduct?'SELECT id,code,name FROM products WHERE id=?':'SELECT id,product_id,sku,color,size FROM product_variants WHERE id=?').get(id);
  if(!row)throw fail(404,'Data tidak ditemukan.');
  const exists=db.prepare('SELECT 1 FROM '+table+' WHERE '+column+'=?').get(id);
  if(Boolean(exists)===archived)return {id,archived};
  if(!isProduct&&!db.prepare('SELECT 1 FROM active_products WHERE id=?').get(row.product_id))throw fail(409,'Pulihkan produk induk terlebih dahulu.');
  if(archived){
   const hasStock=isProduct?db.prepare('SELECT 1 FROM product_variants v JOIN inventory_stock s ON s.variant_id=v.id WHERE v.product_id=? AND s.quantity<>0').get(id):db.prepare('SELECT 1 FROM inventory_stock WHERE variant_id=? AND quantity<>0').get(id);
   if(hasStock)throw fail(409,'Koreksi stok menjadi 0 terlebih dahulu sebelum mengarsipkan.');
   db.prepare('INSERT INTO '+table+' VALUES(?,?,?,?)').run(id,reason,actor.id,now());
  }else db.prepare('DELETE FROM '+table+' WHERE '+column+'=?').run(id);
  audit(db,actor,'inventory.'+kind+'.'+(archived?'archived':'restored'),kind,id,{archived:!archived},{archived},reason);
  return {id,archived};
 });
}
export function archives(db,actor){
 permit(actor);
 return {products:db.prepare('SELECT p.id,p.code,p.name,a.reason,a.created_at FROM product_archives a JOIN products p ON p.id=a.product_id ORDER BY a.created_at DESC LIMIT 100').all(),variants:db.prepare('SELECT v.id,v.sku,v.color,v.size,p.name,a.reason,a.created_at FROM variant_archives a JOIN product_variants v ON v.id=a.variant_id JOIN products p ON p.id=v.product_id ORDER BY a.created_at DESC LIMIT 100').all()};
}
export function history(db,actor){
 permit(actor);return db.prepare("SELECT a.created_at,a.action,a.entity_id,a.before_json,a.after_json,a.reason,u.username FROM audit_logs a LEFT JOIN users u ON u.id=a.actor_user_id WHERE a.action IN ('inventory.product.edited','inventory.variant.edited','inventory.stock.corrected','inventory.product.archived','inventory.product.restored','inventory.variant.archived','inventory.variant.restored') ORDER BY a.created_at DESC LIMIT 100").all();
}

export function restoreBarcode(db,actor,input){
 permit(actor);const barcode=str(input?.barcode,'Barcode',64),id=str(input?.variantId,'Varian',100),reason=str(input?.reason,'Alasan',200);
 return tx(db,()=>{
  const v=db.prepare('SELECT id,product_id FROM product_variants WHERE barcode=? COLLATE NOCASE').get(barcode);
  if(!v||v.id!==id)throw fail(409,'Data barcode berubah. Scan ulang.');
  const parent=Boolean(db.prepare('SELECT 1 FROM product_archives WHERE product_id=?').get(v.product_id)),variant=Boolean(db.prepare('SELECT 1 FROM variant_archives WHERE variant_id=?').get(id));
  if(!parent&&!variant)return {id,restored:true};
  if(parent!==input.productArchived||variant!==input.variantArchived)throw fail(409,'Status arsip berubah. Scan ulang.');
  if(parent){db.prepare('DELETE FROM product_archives WHERE product_id=?').run(v.product_id);audit(db,actor,'inventory.product.restored','product',v.product_id,{archived:true},{archived:false},reason);}
  if(variant){db.prepare('DELETE FROM variant_archives WHERE variant_id=?').run(id);audit(db,actor,'inventory.variant.restored','variant',id,{archived:true},{archived:false},reason);}
  return {id,restored:true};
 });
}
