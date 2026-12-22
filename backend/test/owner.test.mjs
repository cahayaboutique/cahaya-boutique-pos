import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createApi} from '../src/api.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
test('Owner dashboard: authorized for ADMIN and SUPERADMIN; actual account counts; no fabricated finances',async()=>{
 const db=openDb(':memory:');migrate(db,migrations);const p='temporary-test-password-123';
 for(const [username,role] of [['dev','SUPERADMIN'],['owner','ADMIN']])createBootstrap(db,{username,fullName:username,password:p,role});
 const server=createApi(db);
 try{
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const get=headers=>fetch(base+'/api/owner/status',{headers});
 async function sign(username){const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password:p})});assert.equal(r.status,200);return {Cookie:r.headers.get('set-cookie').split(';')[0]};}
 assert.equal((await get()).status,401);
 assert.equal((await get(await sign('dev'))).status,200);
 const owner=await sign('owner'),r=await get(owner);assert.equal(r.status,200);const d=await r.json();
 assert.deepEqual(d.metrics,{sales:0,stock:0,cash:null,profit:null});
 assert.equal(d.employees.KASIR.registered,0);
 db.prepare('INSERT INTO users(id,username,password_hash,role_id,created_at,updated_at) VALUES (?,?,?,?,?,?)').run('test-kasir','sample-kasir','non-real-test-hash','KASIR','now','now');
 const after=await (await get(owner)).json();assert.equal(after.employees.KASIR.registered,1);assert.equal(after.employees.KASIR.active,1);assert.equal(after.employees.KASIR.activeSessions,0);
 assert.equal((await fetch(base+'/api/developer/status',{headers:owner})).status,403);
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}db.close();}
});
