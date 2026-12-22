import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createApi} from '../src/api.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
test('supplier batch receipts: roles, atomic movement, duplicate protection, history and price snapshots',async()=>{
 const db=openDb(':memory:');migrate(db,migrations);
 const password='test-only-long-passphrase';
 for(const [username,role] of [['dev','SUPERADMIN'],['owner','ADMIN']])createBootstrap(db,{username,fullName:username,password,role});
 const server=createApi(db);
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
  const req=(route,headers={},data)=>fetch(base+route,{headers:{...headers,...(data!==undefined?{'Content-Type':'application/json'}:{})},...(data!==undefined?{method:'POST',body:JSON.stringify(data)}:{})});
  const sign=async username=>{const r=await req('/api/auth/login',{}, {username,password});assert.equal(r.status,200);return {Cookie:r.headers.get('set-cookie').split(';')[0]};};
  const dev=await sign('dev'),owner=await sign('owner');
  for(const role of ['KASIR','STOKER'])assert.equal((await req('/api/owner/staff',dev,{username:role,fullName:role,password,role})).status,201);
  const cashier=await sign('KASIR'),stock=await sign('STOKER');
  const p=await (await req('/api/inventory/products',stock,{code:'P1',name:'Product',category:'Category'})).json();
  const make=async sku=>{const r=await req('/api/inventory/variants',stock,{productId:p.id,sku,color:'Blue',size:sku,cost:10,price:20});assert.equal(r.status,201);return r.json();};
  const v=await make('V1'),w=await make('V2');
  const s={name:'Test Supplier',phone:'123',address:'Test address'};
  assert.equal((await req('/api/purchase/suppliers',cashier)).status,403);
  assert.equal((await req('/api/purchase/suppliers',cashier,s)).status,403);
  const supply=await req('/api/purchase/suppliers',stock,s);assert.equal(supply.status,201);const supplier=await supply.json();
  assert.equal((await req('/api/purchase/suppliers',owner,{...s,name:' test supplier '})).status,409);
  assert.equal((await (await req('/api/purchase/suppliers?q=test',dev)).json()).length,1);
  const batch={supplierId:supplier.id,invoice:'INV-1',note:'test',requestId:'batch1',items:[{variantId:v.id,quantity:5,unitCost:12},{variantId:w.id,quantity:3,unitCost:15}]};
  assert.equal((await req('/api/purchase/receive',cashier,batch)).status,403);
  assert.equal((await req('/api/purchase/receive',stock,{...batch,items:[...batch.items,{variantId:'zz-invalid',quantity:1,unitCost:1}]})).status,404);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM purchases').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM stock_movements').get().n,0);
  const result=await req('/api/purchase/receive',stock,batch);assert.equal(result.status,201);const purchase=await result.json();assert.equal(purchase.total,105);
  const repeat=await req('/api/purchase/receive',stock,batch);assert.equal(repeat.status,201);assert.equal((await repeat.json()).duplicate,true);
  assert.equal((await req('/api/purchase/receive',stock,{...batch,requestId:'batch2'})).status,409);
  assert.equal((await req('/api/purchase/receive',stock,{...batch,items:[{...batch.items[0],quantity:8}]})).status,409);
  assert.equal((await req('/api/purchase/receive',stock,{...batch,invoice:'INV-2',requestId:'batch3',items:[batch.items[0],batch.items[0]]})).status,400);
  assert.equal((await req('/api/purchase/history',cashier)).status,403);
  assert.equal((await req('/api/purchase/detail?id='+purchase.id,cashier)).status,403);
  for(const headers of [dev,owner,stock]){
   const history=await (await req('/api/purchase/history?q=inv-1',headers)).json();assert.equal(history.length,1);assert.equal(history[0].total,105);assert.equal(history[0].units,8);
   const d=await (await req('/api/purchase/detail?id='+purchase.id,headers)).json();assert.equal(d.items.length,2);assert.equal(d.items[0].unit_cost,12);
  }
  assert.equal(db.prepare('SELECT SUM(quantity) AS n FROM stock_movements').get().n,8);
  assert.equal(db.prepare('SELECT cost FROM product_variants WHERE id=?').get(v.id).cost,10);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action='purchase.received'").get().n,1);
  assert.throws(()=>db.exec('DELETE FROM purchase_items'));
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}db.close();}
});
