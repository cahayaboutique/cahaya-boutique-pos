import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap,hashPassword,verifyPassword,login,session} from '../src/auth.mjs';
import {createApi} from '../src/api.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
const password='test-only-long-passphrase';
function setup(){const db=openDb(':memory:');migrate(db,migrations);return db;}
test('password hash and verification',()=>{const a=hashPassword(password),b=hashPassword(password);assert.notEqual(a,b);assert(!a.includes(password));assert(verifyPassword(password,a));assert(!verifyPassword('wrong',a));assert.throws(()=>hashPassword('four'));});
test('bootstrap restricted and stored token hashed',()=>{const db=setup();try{
 const u=createBootstrap(db,{username:'dev',fullName:'Dev Test',password,role:'SUPERADMIN'});
 assert.throws(()=>createBootstrap(db,{username:'dev2',fullName:'Dev 2',password,role:'SUPERADMIN'}));
 assert.throws(()=>createBootstrap(db,{username:'cashier',fullName:'Cashier',password,role:'KASIR'}));
 assert.equal(login(db,'dev','wrong'),null);
 const result=login(db,'dev',password);assert(result.token);
 assert.notEqual(db.prepare('SELECT token_hash FROM user_sessions').get().token_hash,result.token);
 assert.equal(session(db,result.token).id,u.id);
 db.prepare('UPDATE users SET active=0 WHERE id=?').run(u.id);assert.equal(session(db,result.token),null);
 }finally{db.close();}
});
test('loopback HTTP: login, authorization, logout, host/origin and rate limit',async()=>{
 const db=setup(); const server=createApi(db);
 try{
 for(const [username,role] of [['dev','SUPERADMIN'],['owner','ADMIN']])createBootstrap(db,{username,fullName:username,password,role});
 await new Promise(r=>server.listen(0,'127.0.0.1',r)); const url='http://127.0.0.1:'+server.address().port;
 const req=(route,options)=>fetch(url+route,options);
 assert.equal((await req('/api/health')).status,200);
 assert.equal((await req('/api/auth/me')).status,401);
 assert.equal((await req('/api/health',{headers:{Origin:'https://example.invalid'}})).status,403);
 async function sign(username){const r=await req('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});assert.equal(r.status,200);const header=r.headers.get('set-cookie');assert(header.includes('HttpOnly'));assert(header.includes('SameSite=Strict'));return header.split(';')[0];}
 const dev=await sign('dev'), owner=await sign('owner');
 assert.equal((await req('/api/developer/health',{headers:{Cookie:dev}})).status,200);
 assert.equal((await req('/api/developer/health',{headers:{Cookie:owner}})).status,403);
 const me=await (await req('/api/auth/me',{headers:{Cookie:owner}})).json();assert.equal(me.role_id,'ADMIN');assert(!('password_hash' in me));
 assert.equal((await req('/api/auth/logout',{method:'POST',headers:{Cookie:owner}})).status,200);
 assert.equal((await req('/api/auth/me',{headers:{Cookie:owner}})).status,401);
 for(let i=0;i<5;i++)assert.equal((await req('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'missing',password})})).status,401);
 assert.equal((await req('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'dev',password})})).status,429);
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));} db.close();}
});
