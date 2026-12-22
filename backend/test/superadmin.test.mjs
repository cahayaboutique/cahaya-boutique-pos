import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap,login,session} from '../src/auth.mjs';
import {createApi} from '../src/api.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
test('Superadmin hierarchy: manage Admin, Kasir, Stoker; owner cannot manage Admin; protected root and actual audit',async()=>{
 const db=openDb(':memory:');migrate(db,migrations);
 const pass='test-only-long-passphrase';
 const root=createBootstrap(db,{username:'dev',fullName:'Dev',password:pass,role:'SUPERADMIN'});
 createBootstrap(db,{username:'owner',fullName:'Owner',password:pass,role:'ADMIN'});
 db.prepare('INSERT INTO permissions VALUES (?,?)').run('test.future','future permission');
 assert(session(db,login(db,'dev',pass).token).permissions.includes('test.future'));
 const server=createApi(db);
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
  const req=(route,headers={},data)=>fetch(base+route,{headers:{...headers,...(data?{'Content-Type':'application/json'}:{})},...(data?{method:'POST',body:JSON.stringify(data)}:{})});
  const sign=async(username,password=pass)=>{const r=await req('/api/auth/login',{}, {username,password});assert.equal(r.status,200);return {Cookie:r.headers.get('set-cookie').split(';')[0]};};
  const dev=await sign('dev'),owner=await sign('owner'),route='/api/owner/staff';
  const add=(headers,role,username,password)=>req(route,headers,{username,fullName:username,password,role});
  assert.equal((await add(dev,'SUPERADMIN','extra-root',pass)).status,400);
  assert.equal((await add(owner,'ADMIN','extra-owner',pass)).status,400);
  assert.equal((await add(dev,'ADMIN','new-owner','abcd')).status,400);
  const a=await add(dev,'ADMIN','new-owner','abcde');assert.equal(a.status,201);const admin=await a.json();assert.equal(admin.role_id,'ADMIN');
  for(const role of ['KASIR','STOKER'])assert.equal((await add(dev,role,role,'abcdefgh')).status,201);
  const accounts=(await (await req(route,dev)).json()).staff;assert.equal(accounts.length,4);assert(accounts.some(x=>x.id===admin.id));assert(!accounts.some(x=>x.id===root.id));
  assert.equal((await (await req(route,owner)).json()).staff.length,2);
  const status=(headers,id,active)=>req(route+'/status',headers,{id,active});
  assert.equal((await status(dev,root.id,false)).status,404);
  assert.equal((await status(owner,admin.id,false)).status,404);
  const other=await sign('new-owner','abcde');assert.equal((await status(dev,admin.id,false)).status,200);assert.equal((await req('/api/auth/me',other)).status,401);
  assert.equal((await status(dev,admin.id,true)).status,200);assert.equal((await req('/api/auth/me',other)).status,401);await sign('new-owner','abcde');
  assert.equal((await req('/api/owner/status',dev)).status,200);
  assert.equal((await req('/api/developer/status',owner)).status,403);
  const cashier=await sign('KASIR','abcdefgh');assert.equal((await req(route,cashier)).status,403);
  const audit=db.prepare("SELECT actor_role FROM audit_logs WHERE entity_id=? AND action='staff.created'").get(admin.id);assert.equal(audit.actor_role,'SUPERADMIN');
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}db.close();}
});
