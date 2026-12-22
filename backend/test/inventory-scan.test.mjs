import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createApi} from '../src/api.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
test('Add goods barcode lookup: exact, leading zero, case-insensitive, archived, authorized, read only, duplicate guard',async()=>{
 const db=openDb(':memory:');migrate(db,migrations);const password='test-only-passphrase';
 createBootstrap(db,{username:'dev',fullName:'Developer',password,role:'SUPERADMIN'});
 const server=createApi(db);
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
  const req=(path,h={},data)=>fetch(base+path,{headers:{...h,...(data!==undefined?{'Content-Type':'application/json'}:{})},...(data!==undefined?{method:'POST',body:JSON.stringify(data)}:{})});
  const sign=async username=>{const r=await req('/api/auth/login',{}, {username,password});assert.equal(r.status,200);return {Cookie:r.headers.get('set-cookie').split(';')[0]};};
  const dev=await sign('dev');
  for(const role of ['ADMIN','STOKER','KASIR'])assert.equal((await req('/api/owner/staff',dev,{username:role,fullName:role,password,role})).status,201);
  const admin=await sign('ADMIN'),stoker=await sign('STOKER'),cashier=await sign('KASIR');
  const post=async(path,h,d)=>{const a=await req(path,h,d);assert.equal(a.status,201);return a.json();};
  const lookup=(barcode,h=stoker)=>req('/api/inventory/scan?barcode='+encodeURIComponent(barcode),h);
  assert.equal((await lookup('000Ab123',{})).status,401);
  assert.equal((await lookup('000Ab123',cashier)).status,403);
  assert.equal((await lookup('')).status,400);
  assert.equal((await lookup('a'.repeat(65))).status,400);
  assert.deepEqual(await (await lookup('000Ab123')).json(),{status:'new',barcode:'000Ab123'});
  const p=await post('/api/inventory/products',stoker,{name:'Gamis',category:'Fashion'});
  const input={productId:p.id,color:'Black',size:'M',cost:100,price:125,barcode:'000Ab123'};
  const v=await post('/api/inventory/variants',stoker,input);
  for(const actor of [admin,stoker,dev]){
   const result=await (await lookup('000ab123',actor)).json();assert.equal(result.status,'found');assert.equal(result.variant.id,v.id);assert.equal(result.variant.barcode,'000Ab123');assert.equal(result.variant.quantity,0);assert.equal(result.variant.price,125);
  }
  assert.equal((await (await lookup('Ab123')).json()).status,'new');
  assert.equal((await req('/api/inventory/variants',stoker,{...input,color:'Red',barcode:'000ab123'})).status,409);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM stock_movements').get().n,0);
  assert.equal((await req('/api/inventory/admin/archive',admin,{id:v.id,kind:'variant',archived:true,reason:'test'})).status,200);
  assert.deepEqual(await (await lookup('000Ab123')).json(),{status:'archived'});
  assert.equal((await req('/api/inventory/admin/archive',dev,{id:p.id,kind:'product',archived:true,reason:'simulasi'})).status,200);
  const arch=await (await lookup('000ab123',dev)).json();
  assert.equal(arch.archive.id,v.id);assert.equal(arch.archive.productArchived,true);assert.equal(arch.archive.variantArchived,true);
  const restore={barcode:'000Ab123',variantId:v.id,productArchived:true,variantArchived:true,reason:'restore test'};
  assert.equal((await req('/api/inventory/admin/restore-barcode',stoker,restore)).status,403);
  assert.equal((await req('/api/inventory/admin/restore-barcode',dev,restore)).status,200);
  const found=await (await lookup('000Ab123',stoker)).json();
  assert.equal(found.status,'found');assert.equal(found.variant.id,v.id);assert.equal(found.variant.quantity,0);
  assert.equal((await req('/api/inventory/admin/archive',admin,{id:v.id,kind:'variant',archived:true,reason:'test again'})).status,200);
  assert.equal((await req('/api/inventory/admin/restore-barcode',admin,{...restore,productArchived:false})).status,200);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM product_variants').get().n,1);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}db.close();}
});
