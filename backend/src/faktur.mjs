import {randomUUID} from 'node:crypto';
const fail=(status,message)=>Object.assign(Error(message),{status});
const allSales=a=>['ADMIN','SUPERADMIN'].includes(a?.role_id)&&a.permissions?.includes('pos.sell');
const sell=a=>a?.permissions?.includes('pos.sell');
const buy=a=>a?.permissions?.includes('purchase.manage')&&a.permissions.includes('inventory.write');
const permit=a=>{if(!sell(a)&&!buy(a))throw fail(403,'forbidden');};
const saleSelect="SELECT s.id,s.receipt_no AS internal_no,s.cashier_id,s.shift_id,sh.opened_at AS shift_opened_at,s.created_at,s.total,s.paid,s.change_due,p.method,p.reference,printf('%s%08d',c.prefix,c.id) AS faktur_no,u.username,coalesce(up.full_name,u.username) AS actor FROM pos_sales s JOIN cash_shifts sh ON sh.id=s.shift_id JOIN pos_payments p ON p.sale_id=s.id JOIN pos_receipt_codes c ON c.sale_id=s.id JOIN users u ON u.id=s.cashier_id LEFT JOIN user_profiles up ON up.user_id=u.id";
const purchaseSelect="SELECT p.id,p.invoice AS supplier_note,p.note,p.total,p.created_at,printf('CBB%08d',c.id) AS faktur_no,s.name AS supplier,u.username,coalesce(up.full_name,u.username) AS actor FROM purchases p JOIN purchase_faktur_codes c ON c.purchase_id=p.id JOIN suppliers s ON s.id=p.supplier_id JOIN users u ON u.id=p.created_by LEFT JOIN user_profiles up ON up.user_id=p.created_by";
function detail(db,a,type,id){
 permit(a);
 if(typeof id!=='string'||id.length>100)throw fail(400,'ID faktur tidak valid.');
 let header,items;
 if(type==='sale'){
  if(!sell(a))throw fail(403,'forbidden');
  header=db.prepare(saleSelect+' WHERE s.id=? AND (?=1 OR s.cashier_id=?)').get(id,Number(allSales(a)),a.id);
  if(!header)throw fail(404,'Faktur tidak ditemukan atau tidak dapat diakses.');
  items=db.prepare('SELECT variant_id,name,sku,barcode,color,size,quantity,unit_price,subtotal FROM pos_sale_items WHERE sale_id=? ORDER BY name,sku').all(id);
 }else if(type==='purchase'){
  if(!buy(a))throw fail(403,'forbidden');
  header=db.prepare(purchaseSelect+' WHERE p.id=?').get(id);
  if(!header)throw fail(404,'Faktur tidak ditemukan.');
  items=db.prepare('SELECT i.variant_id,v.name,v.sku,v.barcode,v.color,v.size,i.quantity,i.unit_cost AS unit_price,i.quantity*i.unit_cost AS subtotal FROM purchase_items i JOIN purchase_faktur_items v ON v.purchase_item_id=i.id WHERE i.purchase_id=? ORDER BY v.sku').all(id);
 }else throw fail(400,'Jenis faktur tidak valid.');
 const column=type==='sale'?'sale_id':'purchase_id';
 const prints=db.prepare('SELECT r.requested_at,r.paper_width,u.username,coalesce(up.full_name,u.username) AS actor FROM faktur_print_requests r JOIN users u ON u.id=r.requested_by LEFT JOIN user_profiles up ON up.user_id=r.requested_by WHERE r.'+column+'=? ORDER BY r.requested_at DESC,r.id DESC LIMIT 100').all(id);
 const count=db.prepare('SELECT COUNT(*) AS n FROM faktur_print_requests WHERE '+column+'=?').get(id).n;
 return {type,header,items,prints,print_count:count};
}
export function previewFaktur(db,a,type,id){return detail(db,a,type,id);}
export function lookupFaktur(db,a,q){
 permit(a);if(typeof q!=='string'||!q.trim()||q.trim().length>100)throw fail(400,'Masukkan nomor faktur.');
 const code=q.trim().toUpperCase();
 if(sell(a)){
  const row=db.prepare(saleSelect+" WHERE (printf('%s%08d',c.prefix,c.id)=? OR upper(s.receipt_no)=?) AND (?=1 OR s.cashier_id=?)").get(code,code,Number(allSales(a)),a.id);
  if(row)return detail(db,a,'sale',row.id);
 }
 if(buy(a)){
  const row=db.prepare(purchaseSelect+" WHERE printf('CBB%08d',c.id)=?").get(code);
  if(row)return detail(db,a,'purchase',row.id);
 }
 throw fail(404,'Faktur tidak ditemukan atau tidak dapat diakses.');
}
export function recentFaktur(db,a){
 permit(a);const rows=[];
 if(sell(a))rows.push(...db.prepare(saleSelect+' WHERE (?=1 OR s.cashier_id=?) ORDER BY s.created_at DESC,s.id LIMIT 50').all(Number(allSales(a)),a.id).map(x=>({...x,type:'sale'})));
 if(buy(a))rows.push(...db.prepare(purchaseSelect+' ORDER BY p.created_at DESC,p.id LIMIT 50').all().map(x=>({...x,type:'purchase'})));
 return rows.sort((a,b)=>b.created_at.localeCompare(a.created_at)).slice(0,50).map(({type,faktur_no,total,actor,created_at})=>({type,faktur_no,total,actor,created_at}));
}
export function requestPrint(db,a,input){
 const {type,id,width,auto}=input??{};if(auto===true&&type!=='sale')throw fail(400,'Cetak otomatis hanya untuk penjualan.');if(![58,80].includes(width))throw fail(400,'Lebar kertas tidak valid.');
 db.exec('BEGIN IMMEDIATE');try{
  const current=detail(db,a,type,id);
  if(auto===true&&current.print_count>0){db.exec('COMMIT');return {...current,auto_skipped:true};}
  const time=new Date().toISOString(),event=randomUUID();
  db.prepare('INSERT INTO faktur_print_requests VALUES(?,?,?,?,?,?)').run(event,type==='sale'?id:null,type==='purchase'?id:null,a.id,time,width);
  db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,after_json,created_at) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),a.id,a.role_id,'faktur.print.requested',type,id,JSON.stringify({faktur_no:current.header.faktur_no,paper_width:width,request_id:event}),time);
  const result=detail(db,a,type,id);db.exec('COMMIT');return result;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
