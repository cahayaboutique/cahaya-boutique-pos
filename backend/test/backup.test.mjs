import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,existsSync,appendFileSync,renameSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap,login} from '../src/auth.mjs';
import {backupService} from '../src/backup.mjs';
import {restoreDatabase,restoreConfirmation} from '../src/restore-core.mjs';
import {createApi} from '../src/api.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
const password='test-only-password';
function fixture(){const root=mkdtempSync(join(tmpdir(),'cb-backup-')),target=join(root,'cahaya-dev.sqlite'),dir=join(root,'backup');const db=openDb(target);migrate(db,migrations);const d=createBootstrap(db,{username:'dev',password,role:'SUPERADMIN',fullName:'Developer'});const a={id:d.id,role_id:'SUPERADMIN',permissions:['system.health.read']};return {root,target,dir,db,a};}
test('Backup includes WAL transactions, integrity/hash checks, daily scheduler, permissions, and corruption rejection',()=>{
 const f=fixture();const {db,a,dir,root}=f;try{
 const b=backupService(db,{dir,migrations,automatic:true});assert.throws(()=>b.manual({...a,role_id:'ADMIN'}),{status:403});assert.throws(()=>b.list({...a,role_id:'KASIR'}),{status:403});assert.throws(()=>b.check(a,'../bad'),{status:400});
 login(db,'dev',password);b.tick();assert.equal(b.list(a).rows.length,1);b.tick(Date.now()+600001);assert.equal(b.list(a).rows.length,1);
 const snap=b.manual(a),verified=b.verify(snap.id),snapshot=openDb(verified.file);try{assert.equal(snapshot.prepare('SELECT count(*) n FROM user_sessions').get().n,1);}finally{snapshot.close();}
 assert.equal(db.prepare("SELECT count(*) n FROM audit_logs WHERE action='system.backup.succeeded'").get().n,2);
 appendFileSync(verified.file,'invalid');assert.throws(()=>b.check(a,snap.id),{status:400});assert.equal(b.list(a).rows.find(x=>x.id===snap.id).available,false);
 const blocked=join(root,'blocked');writeFileSync(blocked,'not a directory');const bad=backupService(db,{dir:blocked,migrations,automatic:true});bad.tick();assert.ok(db.prepare("SELECT 1 FROM audit_logs WHERE action='system.backup.failed'").get());
 }finally{db.close();rmSync(root,{recursive:true,force:true});}
});
test('Offline restore creates pre-restore backup, rolls back snapshot, revokes sessions, disables device restriction, and preserves barcode counter',()=>{
 const f=fixture(),{db,a,dir,target,root}=f;let closed=false;try{
 login(db,'dev',password);const b=backupService(db,{dir,migrations});const snap=b.manual(a);db.exec("UPDATE internal_barcode_counter SET next_number=100 WHERE id=1; UPDATE device_policy SET enforce=1 WHERE id=1");
 createBootstrap(db,{username:'owner',fullName:'Owner',password,role:'ADMIN'});db.close();closed=true;
 const opt={target,dir,migrations,id:snap.id,username:'dev',password,confirm:restoreConfirmation};
 assert.throws(()=>restoreDatabase({...opt,password:'wrong'}),/Autentikasi/);assert.throws(()=>restoreDatabase({...opt,confirm:'no'}),/Konfirmasi/);
 const restored=restoreDatabase(opt);assert.ok(restored.priorBackup);
 const after=openDb(target);try{assert.equal(after.prepare('SELECT count(*) n FROM users').get().n,1);assert.equal(after.prepare('SELECT count(*) n FROM user_sessions WHERE revoked_at IS NULL').get().n,0);assert.equal(after.prepare('SELECT enforce FROM device_policy').get().enforce,0);assert.equal(after.prepare('SELECT next_number FROM internal_barcode_counter').get().next_number,100);assert.ok(after.prepare("SELECT 1 FROM audit_logs WHERE action='system.backup.restored'").get());const prior=backupService(after,{dir,migrations}).verify(restored.priorBackup);assert.ok(existsSync(prior.file));}finally{after.close();}
 renameSync(target,target+'.saved');assert.equal(restoreDatabase(opt).priorBackup,null);assert.ok(existsSync(target));
 }finally{if(!closed)db.close();rmSync(root,{recursive:true,force:true});}
});
test('Backup API enforces login and Superadmin; manual and verification succeed',async()=>{
 const {db,a,dir,root}=fixture();const b=backupService(db,{dir,migrations});createBootstrap(db,{username:'owner',fullName:'Owner',password,role:'ADMIN'});
 const s=createApi(db,{backups:b});try{await new Promise(r=>s.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+s.address().port;
 async function sign(username){const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});assert.equal(r.status,200);return {Cookie:r.headers.get('set-cookie').split(';')[0],'Content-Type':'application/json'};}
 assert.equal((await fetch(base+'/api/backups/list')).status,401);const owner=await sign('owner');assert.equal((await fetch(base+'/api/backups/list',{headers:owner})).status,403);
 const dev=await sign('dev'),made=await fetch(base+'/api/backups/create',{method:'POST',headers:dev,body:'{}'});assert.equal(made.status,201);const x=await made.json();assert.equal((await fetch(base+'/api/backups/verify',{method:'POST',headers:dev,body:JSON.stringify({id:x.id})})).status,200);
 }finally{s.closeAllConnections();await new Promise(r=>s.close(r));db.close();rmSync(root,{recursive:true,force:true});}
});
