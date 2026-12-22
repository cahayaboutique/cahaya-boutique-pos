import {reservedQuantity} from './holds.mjs';
import {randomUUID} from 'node:crypto';
import {reserveInternalBarcode} from './barcode.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
const now=()=>new Date().toISOString();
const key=s=>s.normalize('NFKC').trim().replace(/\s+/g,' ').toUpperCase();
const text=(value,name,max,optional=false)=>{
 if(optional&&(value===undefined||value===null||value===''))return '';
 if(typeof value!=='string'||!value.trim()||value.trim().length>max)throw fail(400,name+' wajib diisi, maksimal '+max+' karakter.');
 return value.trim();
};
function code(s,label){const value=key(text(s,label,64));if(!/^[A-Z0-9._-]+$/.test(value))throw fail(400,label+' hanya huruf, angka, titik, garis bawah dan strip.');return value;}
function skuPart(value,length,fallback){return value.normalize('NFKD').replace(/[\u0300-\u036f]/g,'').toUpperCase().replace(/[^A-Z0-9]+/g,'-').replace(/^-+|-+$/g,'').slice(0,length).replace(/-+$/g,'')||fallback;}
function autoSku(db,productCode,color,size){
 const base=skuPart(productCode,32,'PROD')+'-'+skuPart(color,14,'VAR')+'-'+skuPart(size,10,'SIZE');
 const lookup=db.prepare('SELECT 1 FROM product_variants WHERE sku=?');
 if(!lookup.get(base))return base;
 for(let n=2;n<=9999;n++){const candidate=base+'-'+n;if(!lookup.get(candidate))return candidate;}
 throw fail(409,'Tidak dapat menentukan SKU unik. Masukkan SKU manual.');
}
function money(s,label){if(!Number.isSafeInteger(s)||s<0||s>1000000000)throw fail(400,label+' harus bilangan bulat rupiah 0–1 miliar.');return s;}
function permit(actor,permission){if(!actor?.permissions?.includes(permission))throw fail(403,'forbidden');}
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}
function audit(db,actor,action,id,data){db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,after_json,created_at) VALUES (?,?,?,?,?,?,?,?)').run(randomUUID(),actor.id,actor.role_id,action,'inventory',id,JSON.stringify(data),now());}
export function inventoryTotals(db){
 return db.prepare('SELECT (SELECT COUNT(*) FROM active_products) AS products,(SELECT COUNT(*) FROM active_variants) AS variants,COALESCE((SELECT SUM(s.quantity) FROM inventory_stock s JOIN active_variants v ON v.id=s.variant_id),0) AS units,(SELECT COUNT(*) FROM inventory_stock s JOIN active_variants v ON v.id=s.variant_id WHERE s.quantity<=0) AS empty').get();
}
export function catalog(db,actor,query=''){
 permit(actor,'inventory.read');const q=text(query,'Pencarian',120,true), needle=key(q);
 const products=db.prepare('SELECT id,code,name,category FROM active_products WHERE instr(upper(name),?)>0 OR instr(code,?)>0 OR instr(upper(category),?)>0 OR id IN (SELECT product_id FROM active_variants WHERE instr(sku,?)>0 OR instr(upper(COALESCE(barcode,\'\')),?)>0) ORDER BY name LIMIT 100').all(needle,needle,needle,needle,needle);
 const where="WHERE instr(upper(p.name),?)>0 OR instr(p.code,?)>0 OR instr(upper(p.category),?)>0 OR instr(v.sku,?)>0 OR instr(upper(COALESCE(v.barcode,'')),?)>0 OR instr(upper(v.color),?)>0 OR instr(upper(v.size),?)>0";
 const cost=actor.permissions.includes('inventory.cost.read')?',v.cost':'';
 const variants=db.prepare('SELECT v.id,v.product_id,p.name,p.code,p.category,v.sku,v.barcode,v.color,v.size,v.price,s.quantity'+cost+' FROM active_variants v JOIN active_products p ON p.id=v.product_id JOIN inventory_stock s ON s.variant_id=v.id '+where+' ORDER BY CASE WHEN v.barcode=? THEN 0 WHEN v.sku=? THEN 1 ELSE 2 END,p.name,v.color,v.size LIMIT 100').all(needle,needle,needle,needle,needle,needle,needle,q,needle);
 return {totals:inventoryTotals(db),products,variants:variants.map(x=>{const reserved=reservedQuantity(db,x.id);return {...x,reserved,available:x.quantity-reserved};})};
}
export function lookupBarcode(db,actor,value){
 permit(actor,'inventory.write');
 const barcode=text(value,'Barcode',64);
 const cost=actor.permissions.includes('inventory.cost.read')?',v.cost':'';
 const v=db.prepare('SELECT v.id,v.product_id,p.name,p.code,p.category,v.sku,v.barcode,v.color,v.size,v.price,s.quantity'+cost+' FROM active_variants v JOIN active_products p ON p.id=v.product_id JOIN inventory_stock s ON s.variant_id=v.id WHERE v.barcode=? COLLATE NOCASE').get(barcode);
 if(v)return {status:'found',variant:v};
 const archived=db.prepare('SELECT v.id,v.product_id,p.name,v.color,v.size,EXISTS(SELECT 1 FROM product_archives a WHERE a.product_id=p.id) AS productArchived,EXISTS(SELECT 1 FROM variant_archives a WHERE a.variant_id=v.id) AS variantArchived FROM product_variants v JOIN products p ON p.id=v.product_id WHERE v.barcode=? COLLATE NOCASE').get(barcode);
 if(archived){if(['ADMIN','SUPERADMIN'].includes(actor.role_id)&&actor.permissions.includes('inventory.manage'))return {status:'archived',archive:{...archived,productArchived:Boolean(archived.productArchived),variantArchived:Boolean(archived.variantArchived)}};return {status:'archived'};}
 return {status:'new',barcode};
}
function autoProductCode(db){
 const n=db.prepare("SELECT COALESCE(MAX(CAST(substr(code,4) AS INTEGER)),0) AS n FROM products WHERE length(code)=9 AND code GLOB 'PRD[0-9][0-9][0-9][0-9][0-9][0-9]'").get().n+1;
 if(n>999999)throw fail(409,'Kode produk otomatis habis. Masukkan kode produk manual.');
 return 'PRD'+String(n).padStart(6,'0');
}
export function createProduct(db,actor,input){
 permit(actor,'inventory.write');const product={id:randomUUID(),code:input?.code==null||(typeof input.code==='string'&&!input.code.trim())?null:code(input.code,'Kode produk'),name:text(input?.name,'Nama produk',120),category:text(input?.category,'Kategori',80)};
 return tx(db,()=>{
  if(!product.code)product.code=autoProductCode(db);
  if(db.prepare('SELECT 1 FROM products WHERE code=? OR name_key=?').get(product.code,key(product.name)))throw fail(409,'Produk sudah ada. Cari produk yang sama untuk menambahkan varian.');
  db.prepare('INSERT INTO products VALUES (?,?,?,?,?,?,?)').run(product.id,product.code,product.name,key(product.name),product.category,now(),actor.id);
  audit(db,actor,'inventory.product.created',product.id,product);return product;
 });
}
export function createVariant(db,actor,input){
 permit(actor,'inventory.write');
 const v={id:randomUUID(),product_id:text(input?.productId,'Produk',100),sku:input?.sku==null||(typeof input.sku==='string'&&!input.sku.trim())?null:code(input.sku,'SKU'),barcode:text(input?.barcode,'Barcode',64,true)||null,color:text(input?.color,'Warna',60),size:text(input?.size,'Ukuran',40),cost:money(input?.cost,'Harga modal'),price:money(input?.price,'Harga jual')};
 return tx(db,()=>{
  const product=db.prepare('SELECT code FROM active_products WHERE id=?').get(v.product_id);if(!product)throw fail(404,'Produk tidak ditemukan.');
  if(!v.sku)v.sku=autoSku(db,product.code,v.color,v.size);
  if(!v.barcode){permit(actor,'barcode.manage');v.barcode=reserveInternalBarcode(db);}
  if(db.prepare('SELECT 1 FROM product_variants WHERE sku=? OR (barcode IS NOT NULL AND barcode=? COLLATE NOCASE) OR (product_id=? AND color_key=? AND size_key=?)').get(v.sku,v.barcode,v.product_id,key(v.color),key(v.size)))throw fail(409,'SKU, barcode atau kombinasi warna dan ukuran sudah ada.');
  db.prepare('INSERT INTO product_variants VALUES (?,?,?,?,?,?,?,?,?,?,?,?)').run(v.id,v.product_id,v.sku,v.barcode,v.color,v.size,key(v.color),key(v.size),v.cost,v.price,now(),actor.id);
  audit(db,actor,'inventory.variant.created',v.id,v);return v;
 });
}
export function receiveStock(db,actor,input){
 permit(actor,'inventory.write');
 const variantId=text(input?.variantId,'Varian',100),reference=text(input?.reference,'Keterangan',120,true),requestId=text(input?.requestId,'ID permintaan',100),quantity=input?.quantity;
 if(!Number.isSafeInteger(quantity)||quantity<1||quantity>1000000)throw fail(400,'Jumlah stok harus bilangan bulat 1–1.000.000.');
 return tx(db,()=>{
  const previous=db.prepare('SELECT id,variant_id,quantity,reference,created_by FROM stock_movements WHERE request_id=?').get(requestId);
  if(previous){if(previous.variant_id!==variantId||previous.quantity!==quantity||previous.reference!==reference||previous.created_by!==actor.id)throw fail(409,'ID permintaan telah digunakan.');return {id:previous.id,duplicate:true};}
  if(!db.prepare('SELECT 1 FROM active_variants WHERE id=?').get(variantId))throw fail(404,'Varian tidak ditemukan.');
  const id=randomUUID();db.prepare('INSERT INTO stock_movements VALUES (?,?,?,?,?,?,?,?)').run(id,variantId,'RECEIPT',quantity,reference,requestId,actor.id,now());
  audit(db,actor,'inventory.stock.received',variantId,{movement_id:id,quantity,reference});return {id,duplicate:false};
 });
}
