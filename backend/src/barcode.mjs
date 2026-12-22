import {randomUUID} from 'node:crypto';
const fail=(status,message)=>Object.assign(Error(message),{status});
export function reserveInternalBarcode(db){
 // Called only inside the product/variant or assignment transaction.
 for(let attempt=0;attempt<10000;attempt++){
  const n=db.prepare('SELECT next_number AS n FROM internal_barcode_counter WHERE id=1').get().n;
  if(n>=10000000000)throw fail(409,'Nomor barcode internal habis.');
  db.prepare('UPDATE internal_barcode_counter SET next_number=? WHERE id=1').run(n+1);
  const barcode='CB'+String(n).padStart(10,'0');
  if(!db.prepare('SELECT 1 FROM product_variants WHERE barcode=? COLLATE NOCASE').get(barcode))return barcode;
 }
 throw fail(409,'Tidak dapat mengalokasikan barcode unik.');
}
export function assignBarcode(db,actor,input){
 if(!actor?.permissions?.includes('barcode.manage')||!actor.permissions.includes('inventory.write'))throw fail(403,'forbidden');
 const id=input?.variantId;
 if(typeof id!=='string'||!id||id.length>100)throw fail(400,'Varian tidak valid.');
 db.exec('BEGIN IMMEDIATE');
 try{
  const row=db.prepare('SELECT id,barcode FROM active_variants WHERE id=?').get(id);
  if(!row)throw fail(404,'Varian tidak ditemukan.');
  if(row.barcode){db.exec('COMMIT');return {id,barcode:row.barcode,existing:true};}
  const barcode=reserveInternalBarcode(db);
  db.prepare('UPDATE product_variants SET barcode=? WHERE id=?').run(barcode,id);
  db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(randomUUID(),actor.id,actor.role_id,'inventory.barcode.assigned','inventory',id,JSON.stringify({barcode:null}),JSON.stringify({barcode}),new Date().toISOString());
  db.exec('COMMIT');return {id,barcode,existing:false};
 }catch(e){db.exec('ROLLBACK');throw e;}
}
