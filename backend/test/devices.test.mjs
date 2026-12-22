import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap,login,session} from '../src/auth.mjs';
import {createStaff} from '../src/staff.mjs';
import {deviceList,deviceSessions,changeDevice,renameDevice,revokeDeviceSession,setDevicePolicy} from '../src/devices.mjs';
import {notificationList} from '../src/notifications.mjs';
import {createApi} from '../src/api.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));const password='test-only-password';
test('Device policy, browser token binding, approval, session revocation, roles and pending notifications',()=>{
 const db=openDb(':memory:');try{migrate(db,migrations);createBootstrap(db,{username:'dev',fullName:'Dev',password,role:'SUPERADMIN'});createBootstrap(db,{username:'owner',fullName:'Owner',password,role:'ADMIN'});
 const d=login(db,'dev',password,{deviceLabel:'Developer PC'}),dev=session(db,d.token,d.deviceToken);assert.ok(dev.device_id);assert.equal(session(db,d.token),null);assert.equal(session(db,d.token,'0'.repeat(64)),null);
 assert.notEqual(db.prepare('SELECT credential_hash FROM devices WHERE id=?').get(dev.device_id).credential_hash,d.deviceToken);
 const legacy=login(db,'owner',password),owner=session(db,legacy.token);assert.ok(owner);assert.throws(()=>setDevicePolicy(db,dev,{enforce:true,reason:'test'}),{status:409});assert.throws(()=>changeDevice(db,owner,{id:dev.device_id,status:'approved',reason:'test'}),{status:403});assert.equal(deviceList(db,owner).rows.length,0);
 assert.equal(notificationList(db,dev,{category:'device'}).rows.length,1);
 changeDevice(db,dev,{id:dev.device_id,status:'approved',reason:'test'});assert.equal(notificationList(db,dev,{category:'device'}).rows.length,0);
 createStaff(db,dev,{username:'cash1',fullName:'Cash',password,role:'KASIR'});
 setDevicePolicy(db,dev,{enforce:true,reason:'test'});assert.equal(session(db,legacy.token),null);assert.ok(session(db,d.token,d.deviceToken));
 const pending=login(db,'cash1',password,{deviceLabel:'Cash PC'});assert.equal(pending.blocked,'device_pending');assert.ok(!pending.token);assert.ok(pending.deviceToken);
 const target=deviceList(db,dev).rows.find(x=>x.label==='Cash PC');changeDevice(db,dev,{id:target.id,status:'approved',reason:'test'});
 const c=login(db,'cash1',password,{deviceToken:pending.deviceToken});const cashier=session(db,c.token,pending.deviceToken);assert.equal(cashier.device_id,target.id);assert.equal(login(db,'cash1',password).blocked,'device_required');
 assert.throws(()=>deviceList(db,cashier),{status:403});assert.equal(deviceSessions(db,dev,target.id).rows.length,1);renameDevice(db,dev,{id:target.id,label:'PC Kasir 1'});
 assert.throws(()=>changeDevice(db,dev,{id:dev.device_id,status:'revoked',reason:'test'}),{status:409});
 revokeDeviceSession(db,dev,{id:cashier.session_id,reason:'test'});assert.equal(session(db,c.token,pending.deviceToken),null);
 const c2=login(db,'cash1',password,{deviceToken:pending.deviceToken});assert.ok(session(db,c2.token,pending.deviceToken));changeDevice(db,dev,{id:target.id,status:'revoked',reason:'test'});assert.equal(session(db,c2.token,pending.deviceToken),null);assert.equal(login(db,'cash1',password,{deviceToken:pending.deviceToken}).blocked,'device_revoked');
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 }finally{db.close();}
});
test('Device cookie HTTP login and protected API',async()=>{
 const db=openDb(':memory:');migrate(db,migrations);createBootstrap(db,{username:'dev',fullName:'Dev',password,role:'SUPERADMIN'});
 const server=createApi(db);try{await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'dev',password,deviceLabel:'Browser A'})});assert.equal(r.status,200);const cookies=r.headers.getSetCookie().map(x=>x.split(';')[0]);assert.equal(cookies.length,2);const headers={Cookie:cookies.join('; ')};
 assert.equal((await fetch(base+'/api/devices/list',{headers})).status,200);assert.equal((await fetch(base+'/api/auth/me',{headers:{Cookie:cookies[0]}})).status,401);
 const d=await (await fetch(base+'/api/devices/list',{headers})).json();assert.equal(d.rows[0].label,'Browser A');assert.ok(!JSON.stringify(d).includes('credential_hash'));
 }finally{server.closeAllConnections();await new Promise(r=>server.close(r));db.close();}
});
