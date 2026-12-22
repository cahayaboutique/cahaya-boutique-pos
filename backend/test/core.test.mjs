import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,cpSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
const coreMigration=fileURLToPath(new URL('../../database/migrations/001_core.sql',import.meta.url));
const migrations=mkdtempSync(join(tmpdir(),'cb-core-fixture-'));
cpSync(coreMigration,join(migrations,'001_core.sql'));
after(()=>rmSync(migrations,{recursive:true,force:true}));
function setup(fn) {
  const dir=mkdtempSync(join(tmpdir(),'cb-core-'));
  const db=openDb(join(dir,'test.sqlite'));
  try { return fn(db,dir); } finally { db.close(); rmSync(dir,{recursive:true,force:true}); }
}
test('migrations idempotent, roles seeded, no accounts or grants',()=>setup(db=>{
  assert.deepEqual(migrate(db,migrations),['001_core.sql']);
  assert.deepEqual(migrate(db,migrations),[]);
  assert.deepEqual(db.prepare('SELECT id FROM roles ORDER BY id').all().map(x=>x.id),['ADMIN','KASIR','STOKER','SUPERADMIN']);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM users').get().n,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM role_permissions').get().n,0);
}));
test('foreign key and rollback',()=>setup(db=>{
  migrate(db,migrations);
  assert.throws(()=>db.prepare('INSERT INTO users VALUES (?,?,?,?,?,?,?)').run('x','x','test-only','UNKNOWN',1,'now','now'));
  db.exec('BEGIN IMMEDIATE');
  db.prepare('INSERT INTO permissions VALUES (?,?)').run('sample','test');
  db.exec('ROLLBACK');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM permissions').get().n,0);
}));
test('append-only audit and duplicate event',()=>setup(db=>{
  migrate(db,migrations);
  db.prepare("INSERT INTO audit_logs(id,action,entity_type,created_at) VALUES ('a','test','sample','now')").run();
  assert.throws(()=>db.exec("UPDATE audit_logs SET action='changed' WHERE id='a'"));
  assert.throws(()=>db.exec("DELETE FROM audit_logs WHERE id='a'"));
  const add=db.prepare('INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at) VALUES (?,?,?,?,?,?,?,?)');
  add.run('1','same','sample','1','create',1,'{}','now');
  assert.throws(()=>add.run('2','same','sample','1','create',1,'{}','now'));
  assert.throws(()=>add.run('3','different','sample','1','create',1,'bad','now'));
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
}));
test('failed migration atomic and changed migration refused',()=>setup((db,dir)=>{
  const m=join(dir,'m'); cpSync(migrations,m,{recursive:true});
  writeFileSync(join(m,'002_fail.sql'),'CREATE TABLE sample (x INTEGER); invalid sql');
  assert.throws(()=>migrate(db,m));
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM sqlite_schema WHERE name='sample' OR name='roles'").get().n,0);
  rmSync(join(m,'002_fail.sql')); migrate(db,m);
  writeFileSync(join(m,'001_core.sql'),'SELECT 1;');
  assert.throws(()=>migrate(db,m),/history mismatch/);
}));
test('refuses database without tracked history',()=>setup(db=>{
  db.exec('CREATE TABLE existing(x INTEGER)');
  assert.throws(()=>migrate(db,migrations),/without migration history/);
}));
test('database persists on reopening',()=>{
  const dir=mkdtempSync(join(tmpdir(),'cb-persist-')); const path=join(dir,'test.sqlite');
  try { let db=openDb(path); try {migrate(db,migrations);}finally{db.close();}
    db=openDb(path);try{assert.deepEqual(migrate(db,migrations),[]);assert.equal(db.prepare('SELECT COUNT(*) AS n FROM roles').get().n,4);}finally{db.close();}
  }finally{rmSync(dir,{recursive:true,force:true});}
});
