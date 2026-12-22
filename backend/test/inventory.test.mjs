import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createApi} from '../src/api.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
test('central inventory: four roles, variants, barcode, costs private, incoming stock idempotent and audited',async()=>{
 const db=openDb(':memory:');migrate(db,migrations);
 const password='test-only-long-passphrase';
 for(const [username,role] of [['dev','SUPERADMIN'],['owner','ADMIN']])createBootstrap(db,{username,fullName:username,password,role});
 const server=createApi(db);
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
  const req=(route,headers={},data)=>fetch(base+route,{headers:{...headers,...(data!==undefined?{'Content-Type':'application/json'}:{})},...(data!==undefined?{method:'POST',body:JSON.stringify(data)}:{})});
  async function sign(username){const r=await req('/api/auth/login',{}, {username,password});assert.equal(r.status,200);return {Cookie:r.headers.get('set-cookie').split(';')[0]};}
  const dev=await sign('dev'),owner=await sign('owner');
  for(const role of ['KASIR','STOKER'])assert.equal((await req('/api/owner/staff',dev,{username:role,fullName:role,password,role})).status,201);
  const cashier=await sign('KASIR'),stoker=await sign('STOKER');
  assert.equal((await req('/api/inventory')).status,401);
  const path='/api/inventory/products',product={code:'HJ01',name:'Hijab Contoh',category:'Hijab'};
  assert.equal((await req(path,cashier,product)).status,403);
  const p=await req(path,stoker,product);assert.equal(p.status,201);const {id}=await p.json();
  assert.equal((await req(path,owner,{...product,code:'HJ02',name:'  hijab contoh '})).status,409);
  const variant={productId:id,sku:'HJ01-B-M',barcode:'00123',color:'Blue',size:'M',cost:25000,price:45000};
  const create=await req('/api/inventory/variants',stoker,variant);assert.equal(create.status,201);const v=await create.json();
  assert.equal((await req('/api/inventory/variants',stoker,{...variant,sku:'HJ01-X',barcode:'00999',color:'blue'})).status,409);
  assert.equal((await req('/api/inventory/variants',stoker,{...variant,sku:'HJ01-B-L',size:'L',barcode:'00123'})).status,409);
  assert.equal((await req('/api/inventory/variants',owner,{...variant,sku:'HJ01-B-L',size:'L',barcode:'00124',price:50000})).status,201);
  const receipt={variantId:v.id,quantity:7,reference:'Test',requestId:'receipt-test'};
  assert.equal((await req('/api/inventory/receive',cashier,receipt)).status,403);
  assert.equal((await req('/api/inventory/receive',stoker,{...receipt,quantity:0})).status,400);
  assert.equal((await req('/api/inventory/receive',stoker,receipt)).status,201);
  const repeat=await req('/api/inventory/receive',stoker,receipt);assert.equal(repeat.status,201);assert.equal((await repeat.json()).duplicate,true);
  assert.equal((await req('/api/inventory/receive',stoker,{...receipt,quantity:9})).status,409);
  for(const headers of [dev,owner,cashier,stoker]){
   const result=await (await req('/api/inventory?q=00123',headers)).json();
   assert.deepEqual(result.totals,{products:1,variants:2,units:7,empty:1});assert.equal(result.variants.length,1);assert.equal(result.variants[0].quantity,7);assert.equal(result.variants[0].price,45000);
   if(headers===cashier)assert(!('cost' in result.variants[0]));else assert.equal(result.variants[0].cost,25000);
  }
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action='inventory.stock.received'").get().n,1);
  assert.throws(()=>db.exec('DELETE FROM stock_movements'));
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}db.close();}
});
