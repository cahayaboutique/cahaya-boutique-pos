import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createApi} from '../src/api.mjs';
import '../../frontend/public/code128.js';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
test('Code128 encoding checksums, numeric compression and quiet zone',()=>{
 const {encode}=globalThis.CBCode128;
 assert.deepEqual(encode('AB').codes,[104,33,34,102,106]);
 assert.deepEqual(encode('123456').codes,[105,12,34,56,44,106]);
 const auto=encode('CB0000000001');assert.deepEqual(auto.codes.slice(0,4),[104,35,34,99]);assert(auto.modules<=184);
 assert.equal(auto.widths.slice(-7).join(''),'2331112');
 assert.equal(auto.modules,20+auto.widths.reduce((a,b)=>a+b,0));
 assert.throws(()=>encode('é'));
});
test('variant internal barcode allocation, existing barcode preservation, scan lookups and role control',async()=>{
 const db=openDb(':memory:');migrate(db,migrations);const password='test-only-passphrase';
 for(const [username,role] of [['dev','SUPERADMIN'],['owner','ADMIN']])createBootstrap(db,{username,fullName:username,password,role});
 const server=createApi(db);
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
  const req=(route,headers={},data)=>fetch(base+route,{headers:{...headers,...(data!==undefined?{'Content-Type':'application/json'}:{})},...(data!==undefined?{method:'POST',body:JSON.stringify(data)}:{})});
  const sign=async username=>{const r=await req('/api/auth/login',{}, {username,password});assert.equal(r.status,200);return {Cookie:r.headers.get('set-cookie').split(';')[0]};};
  const dev=await sign('dev'),owner=await sign('owner');
  for(const role of ['KASIR','STOKER'])assert.equal((await req('/api/owner/staff',dev,{username:role,fullName:role,password,role})).status,201);
  const cashier=await sign('KASIR'),stoker=await sign('STOKER');
  const p=await (await req('/api/inventory/products',stoker,{code:'P1',name:'Product',category:'Category'})).json();
  const baseVariant={productId:p.id,color:'Blue',cost:10,price:20};
  const make=async(sku,barcode)=>{const r=await req('/api/inventory/variants',stoker,{...baseVariant,sku,size:sku,barcode});assert.equal(r.status,201);return r.json();};
  const manual=await make('M1','CB0000000001');
  const auto=await make('A1','');assert.equal(auto.barcode,'CB0000000002');
  assert.equal((await req('/api/inventory/variants',owner,{...baseVariant,sku:'DUP',size:'DUP',barcode:'cb0000000001'})).status,409);
  const legacy=await make('L1','123456');db.prepare('UPDATE product_variants SET barcode=NULL WHERE id=?').run(legacy.id);
  const route='/api/inventory/barcode',data={variantId:legacy.id};
  assert.equal((await req(route,cashier,data)).status,403);
  const assigned=await req(route,stoker,data);assert.equal(assigned.status,200);const d=await assigned.json();assert.match(d.barcode,/^CB\d{10}$/);
  assert.equal((await (await req(route,dev,data)).json()).barcode,d.barcode);
  assert.equal((await (await req(route,owner,{variantId:manual.id})).json()).barcode,manual.barcode);
  const found=await (await req('/api/inventory?q='+encodeURIComponent(d.barcode),cashier)).json();assert.equal(found.variants[0].id,legacy.id);assert(!('cost' in found.variants[0]));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action='inventory.barcode.assigned'").get().n,1);
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}db.close();}
});
