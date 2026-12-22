import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createStaff} from '../src/staff.mjs';
import {createProduct,createVariant,receiveStock} from '../src/inventory.mjs';
import {openShift,checkout,closeShift} from '../src/pos.mjs';
import {recordCash} from '../src/cash-drawer.mjs';
import {createReturn} from '../src/returns.mjs';
import {syncService,cloudConfig} from '../src/cloud-sync.mjs';
import {handle} from '../../cloud/sync/worker.mjs';
import {envelope} from '../../cloud/sync/protocol.mjs';
import {resetDemo,confirmation} from '../src/reset-demo-core.mjs';
import {createApi} from '../src/api.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url)),password='test-only-password',source='test-cb-01',token='ab'.repeat(32),url='https://example.workers.dev/v1/events';
const cfg={enabled:true,url,source,token};
function fixture(){
 const db=openDb(':memory:');migrate(db,migrations);const dev=createBootstrap(db,{username:'dev',fullName:'Developer',password,role:'SUPERADMIN'}),a={id:dev.id,role_id:'SUPERADMIN',permissions:db.prepare('SELECT code FROM permissions').all().map(x=>x.code)};
 const cashier=createStaff(db,a,{username:'kasir1',fullName:'Kasir',password,role:'KASIR'}),c={id:cashier.id,role_id:'KASIR',permissions:db.prepare("SELECT permission_code FROM role_permissions WHERE role_id='KASIR'").all().map(x=>x.permission_code)};
 return {db,a,c};
}
function receiver(){
 const db=openDb(':memory:');db.exec(readFileSync(new URL('../../cloud/sync/schema.sql',import.meta.url),'utf8'));
 const DB={prepare(sql){return {bind(...args){return {async run(){return db.prepare(sql).run(...args);},async first(){return db.prepare(sql).get(...args)??null;}};}};}};
 const env={CB_SOURCE:source,CB_SYNC_TOKEN:token,DB};return {db,env,fetcher:(url,opts)=>handle(new Request(url,opts),env)};
}
test('Disabled by default, valid TLS config only',()=>{
 assert.equal(cloudConfig({}).enabled,false);assert.equal(cloudConfig({CB_SYNC_ENABLED:'1',CB_SYNC_URL:'http://example.com/v1/events',CB_SYNC_SOURCE:source,CB_SYNC_TOKEN:token}).enabled,false);
 assert.equal(cloudConfig({CB_SYNC_ENABLED:'1',CB_SYNC_URL:url,CB_SYNC_SOURCE:source,CB_SYNC_TOKEN:token}).enabled,true);
});
test('Offline sale remains usable, crash/ACK loss retries exactly once, redact reference and cash note, FIFO, immutable destination',async()=>{
 const {db,a,c}=fixture(),remote=receiver();let clock=Date.now(),lost=true;try{
 const variant=createVariant(db,a,{productId:createProduct(db,a,{name:'Baju',category:'Fashion'}).id,color:'Biru',size:'M',cost:1000,price:2000});
 receiveStock(db,a,{variantId:variant.id,quantity:9,reference:'init',requestId:'stock'});
 const shift=openShift(db,c,{openingCash:10000});
 const disabled=syncService(db,{config:{enabled:false},fetcher:()=>{throw Error('must not send');}});await disabled.tick();assert.equal(disabled.stats().counts.pending,6);
 const sync=syncService(db,{config:cfg,clock:()=>clock,fetcher:async(url,opts)=>{const res=await remote.fetcher(url,opts);if(lost){lost=false;throw Error('lost ACK');}return res;}});
 await sync.tick();assert.equal(sync.stats().counts.error,1);assert.equal(remote.db.prepare('SELECT count(*) n FROM replicated_events').get().n,1);
 const sale=checkout(db,c,{shiftId:shift.id,requestId:'s1',method:'QRIS',confirmed:true,reference:'PRIVATE-REFERENCE',paid:2000,items:[{variantId:variant.id,quantity:1,price:2000}]});assert.equal(sale.total,2000);
 recordCash(db,c,{shiftId:shift.id,kind:'IN',amount:1000,reason:'PRIVATE-REASON',requestId:'m1'});createReturn(db,c,{saleId:sale.id,variantId:variant.id,quantity:1,reason:'PRIVATE-RETURN',requestId:'r1'});closeShift(db,c,{shiftId:shift.id,countedCash:11000});
 assert.throws(()=>resetDemo(db,{username:'dev',password,confirm:confirmation,backupFile:'never-created.sqlite'}),/disinkronkan/);
 await sync.tick();assert.equal(sync.stats().counts.error,1);clock+=16000;await sync.tick();await sync.tick();assert.equal(sync.stats().counts.acked,11);
 const rows=remote.db.prepare('SELECT aggregate_type,event_json FROM replicated_events ORDER BY rowid').all();const posRows=rows.filter(x=>['cash_shift','sale','cash_drawer_movement','sale_return'].includes(x.aggregate_type));assert.deepEqual(posRows.map(x=>x.aggregate_type),['cash_shift','sale','cash_drawer_movement','sale_return','cash_shift']);
 assert.ok(!JSON.stringify(rows).includes('PRIVATE'));assert.equal(JSON.parse(posRows[1].event_json).payload.total,2000);assert.equal(remote.db.prepare('SELECT count(*) n FROM replicated_events').get().n,11);
 assert.equal(syncService(db,{config:{...cfg,source:'another-source'}}).stats().enabled,false);
 assert.throws(()=>sync.list(c),{status:403});assert.equal(sync.list(a).total,11);await sync.stop();
 }finally{db.close();remote.db.close();}
});
test('Worker auth, conflicting event keys, valid ACK checks and restart recovery',async()=>{
 const {db,c,a}=fixture(),remote=receiver();try{
 openShift(db,c,{openingCash:1000});const row=db.prepare('SELECT * FROM sync_queue').get(),e=envelope(row,source);
 const post=(body,key=token)=>handle(new Request(url,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+key},body:JSON.stringify(body)}),remote.env);
 assert.equal((await post(e,'zz')).status,401);assert.equal((await post({...e,source:'wrong-source'})).status,403);
 assert.equal((await post(e)).status,200);assert.equal((await post(e)).status,200);
 assert.equal((await post({...e,event_id:randomUUID()})).status,409);
 assert.equal((await post({...e,payload:{...e.payload,opening_cash:999}})).status,409);
 assert.equal(remote.db.prepare('SELECT count(*) n FROM replicated_events').get().n,1);
 const sync=syncService(db,{config:cfg,fetcher:async()=>new Response(JSON.stringify({ok:true,event_id:row.event_id}),{status:200})});await sync.tick();assert.equal(sync.stats().counts.error,1);assert.equal(db.prepare('SELECT last_error FROM sync_queue').get().last_error,'invalid_ack');await sync.stop();
 db.exec("UPDATE sync_queue SET status='sending'");
 const restarted=syncService(db,{config:cfg,fetcher:remote.fetcher});await restarted.tick();assert.equal(restarted.stats().counts.acked,1);await restarted.stop();
 }finally{db.close();remote.db.close();}
});
test('Permanent conflict blocks subsequent sends and never deletes queue',async()=>{
 const {db,a,c}=fixture();try{openShift(db,c,{openingCash:1000});closeShift(db,c,{shiftId:db.prepare('SELECT id FROM cash_shifts').get().id,countedCash:1000});let calls=0;
 const sync=syncService(db,{config:cfg,fetcher:async()=>{calls++;return new Response('{}',{status:409});}});await sync.tick();await sync.tick();assert.equal(calls,1);assert.equal(sync.stats().counts.error,1);assert.equal(sync.stats().counts.pending,1);assert.throws(()=>sync.retry(a),{status:409});await sync.stop();
 }finally{db.close();}
});
test('Sync API is Superadmin only and stays disabled until configured',async()=>{
 const {db}=fixture(),sync=syncService(db,{config:{enabled:false,reason:'Belum dikonfigurasi'}});const s=createApi(db,{sync});try{await new Promise(r=>s.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+s.address().port;
 async function sign(username){const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});assert.equal(r.status,200);return {Cookie:r.headers.get('set-cookie').split(';')[0],'Content-Type':'application/json'};}
 assert.equal((await fetch(base+'/api/cloud/list')).status,401);assert.equal((await fetch(base+'/api/cloud/list',{headers:await sign('kasir1')})).status,403);const headers=await sign('dev');const r=await fetch(base+'/api/cloud/list',{headers});assert.equal(r.status,200);assert.equal((await r.json()).enabled,false);assert.equal((await fetch(base+'/api/cloud/retry',{headers,method:'POST',body:'{}'})).status,409);
 }finally{s.closeAllConnections();await new Promise(r=>s.close(r));await sync.stop();db.close();}
});
