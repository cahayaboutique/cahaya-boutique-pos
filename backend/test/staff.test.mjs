import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createApi} from '../src/api.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
test('Owner staff management: create only cashier/stoker, revoke sessions, safe output and audit',async()=>{
 const db=openDb(':memory:');migrate(db,migrations);
 const pass='temporary-test-password-123';
 const staffPass='t3st!abc';
 const owner=createBootstrap(db,{username:'owner',fullName:'Owner Test',password:pass,role:'ADMIN'});
 createBootstrap(db,{username:'dev',fullName:'Dev Test',password:pass,role:'SUPERADMIN'});
 const server=createApi(db);
 try{
  await new Promise(r=>server.listen(0,'127.0.0.1',r)); const base='http://127.0.0.1:'+server.address().port;
  const req=(path,headers={},payload)=>fetch(base+path,{headers:{...headers,...(payload?{'Content-Type':'application/json'}:{})},...(payload?{method:'POST',body:JSON.stringify(payload)}:{})});
  async function sign(username,password=pass){const r=await req('/api/auth/login',{}, {username,password});assert.equal(r.status,200);return {Cookie:r.headers.get('set-cookie').split(';')[0]};}
  const admin=await sign('owner'),dev=await sign('dev');
  assert.equal((await req('/api/owner/staff')).status,401);assert.equal((await req('/api/owner/staff',dev)).status,200);
  assert.equal((await req('/api/owner/staff',admin,{username:'nobody',fullName:'No',password:pass,role:'SUPERADMIN'})).status,400);
  assert.equal((await req('/api/owner/staff',admin,{username:'short01',fullName:'Short',password:'1234',role:'KASIR'})).status,400);
  const create=await req('/api/owner/staff',admin,{username:'kasir01',fullName:'Kasir 01',password:staffPass,role:'KASIR',avatarStyle:'hijab'});assert.equal(create.status,201);
  const u=await create.json();assert.equal(u.role_id,'KASIR');assert(!('password_hash' in u));assert(!('password' in u));
  assert.equal((await req('/api/owner/staff',admin,{username:'KASIR01',fullName:'Duplicate',password:pass,role:'STOKER'})).status,409);
  const cashier=await sign('kasir01',staffPass);assert.equal((await req('/api/owner/staff',cashier)).status,403);
  const list=await (await req('/api/owner/staff',admin)).json();assert.equal(list.staff.length,1);assert.equal(list.staff[0].active_sessions,1);assert(!('password_hash' in list.staff[0]));
  assert.equal((await req('/api/owner/staff/status',admin,{id:owner.id,active:false})).status,404);
  assert.equal((await req('/api/owner/staff/status',admin,{id:u.id,active:false})).status,200);
  assert.equal((await req('/api/auth/me',cashier)).status,401);
  assert.equal((await req('/api/auth/login',{}, {username:'kasir01',password:staffPass})).status,401);
  assert.equal((await req('/api/owner/staff/status',admin,{id:u.id,active:true})).status,200);
  assert.equal((await req('/api/auth/me',cashier)).status,401);
  await sign('kasir01',staffPass);
  const audit=db.prepare("SELECT action, before_json, after_json FROM audit_logs WHERE action LIKE 'staff.%'").all();assert.equal(audit.length,3);assert(!JSON.stringify(audit).includes(pass));assert(!JSON.stringify(audit).includes(staffPass));
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}db.close();}
});

test('local development password policy: all four roles accept five characters',async()=>{
 const db=openDb(':memory:');migrate(db,migrations);
 try{
  const {createStaff}=await import('../src/staff.mjs');
  const {hashPassword,login}=await import('../src/auth.mjs');
  for(const role of ['ADMIN','SUPERADMIN'])assert.throws(()=>createBootstrap(db,{username:role,fullName:role,password:'abcd',role}));
  assert.throws(()=>hashPassword('abcd'));
  const owner=createBootstrap(db,{username:'owner',fullName:'Owner',password:'abcde',role:'ADMIN'});
  createBootstrap(db,{username:'dev',fullName:'Dev',password:'12345',role:'SUPERADMIN'});
  assert(login(db,'owner','abcde')?.token);assert(login(db,'dev','12345')?.token);
  const actor={id:owner.id,role_id:'ADMIN',permissions:['owner.staff.manage']};
  for(const [role,password] of [['KASIR','abcde'],['STOKER','12345']]){
   assert.throws(()=>createStaff(db,actor,{username:role,fullName:role,password:'abcd',role}),{status:400});
   const u=createStaff(db,actor,{username:role,fullName:role,password,role});assert.equal(u.role_id,role);
   assert(login(db,role,password)?.token);
  }
 }finally{db.close();}
});
