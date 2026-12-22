import {DatabaseSync} from 'node:sqlite';
import {existsSync,lstatSync,realpathSync,copyFileSync,constants,renameSync,rmSync,openSync,closeSync,fsyncSync,mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {randomUUID} from 'node:crypto';
import {openDb,migrate} from './database.mjs';
import {backupService,validate,validateFile,expectedSchema} from './backup.mjs';
import {authenticateDeveloper} from './reset-demo-core.mjs';
export const restoreConfirmation='PULIHKAN DATABASE UJI';
const synced=db=>db.prepare("SELECT 1 FROM sync_queue WHERE attempt_count>0 OR status IN ('sending','acked') LIMIT 1").get();
const sides=['-wal','-shm','-journal'];
function assertNoSides(p){if(sides.some(s=>existsSync(p+s)))throw Error('File WAL/journal masih ada. Hentikan semua proses database; jangan hapus WAL secara manual.');}
export function restoreDatabase({target,dir,migrations,id,username,password,confirm}){
 if(process.env.NODE_ENV==='production'||confirm!==restoreConfirmation)throw Error('Konfirmasi development tidak cocok.');
 target=resolve(target);if(!target.endsWith('cahaya-dev.sqlite'))throw Error('Target development tidak valid.');
 mkdirSync(dirname(target),{recursive:true});if(realpathSync(dirname(target))!==dirname(target))throw Error('Folder data tidak valid.');
 const existing=existsSync(target);if(existing&&(lstatSync(target).isSymbolicLink()||realpathSync(target)!==target))throw Error('Target bukan file biasa.');
 if(!existing)assertNoSides(target);
 const expected=expectedSchema(migrations),stage=target+'.restore-'+randomUUID();let db,copy,source,prior=null,actor,seq=[],counter=1,createdStage=false;
 try{
  if(existing){
   db=openDb(target);validate(db,expected);actor=authenticateDeveloper(db,username,password);if(synced(db))throw Error('Data sudah/ sedang disinkronkan. Restore lokal ditolak.');
   seq=db.prepare('SELECT name,seq FROM sqlite_sequence').all();counter=db.prepare('SELECT next_number FROM internal_barcode_counter WHERE id=1').get().next_number;
  }
  // The service may use a temporary in-memory handle just to verify a backup if the old DB is missing.
  const temp=existing?null:openDb(':memory:');let chosen;
  try{chosen=backupService(db??temp,{dir,migrations}).verify(id);}finally{temp?.close();}
  const sourceExpected=chosen.m.schemaVersion===expected.version?expected:expectedSchema(migrations,chosen.m.schemaVersion);
  source=new DatabaseSync(chosen.file,{readOnly:true});validate(source,sourceExpected);
  if(synced(source))throw Error('Backup pernah/ sedang disinkronkan. Restore lokal ditolak.');
  if(!existing)actor=authenticateDeveloper(source,username,password);
  if(!source.prepare("SELECT 1 FROM users WHERE role_id='SUPERADMIN' AND active=1 LIMIT 1").get())throw Error('Backup tidak memiliki Superadmin aktif.');
  source.close();source=null;
  copyFileSync(chosen.file,stage,constants.COPYFILE_EXCL);createdStage=true;validateFile(stage,sourceExpected);
  if(existing){prior=backupService(db,{dir,migrations}).create('before-restore',{id:actor,role_id:'SUPERADMIN'}).id;}
  copy=new DatabaseSync(stage);copy.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=DELETE; PRAGMA synchronous=FULL;');migrate(copy,migrations);validate(copy,expected);copy.exec('BEGIN IMMEDIATE');
  try{
   for(const r of seq){const old=copy.prepare('SELECT seq FROM sqlite_sequence WHERE name=?').get(r.name);if(!old)copy.prepare('INSERT INTO sqlite_sequence(name,seq) VALUES(?,?)').run(r.name,r.seq);else if(old.seq<r.seq)copy.prepare('UPDATE sqlite_sequence SET seq=? WHERE name=?').run(r.seq,r.name);}
   copy.prepare('UPDATE internal_barcode_counter SET next_number=max(next_number,?) WHERE id=1').run(counter);
   const at=new Date().toISOString(),targetActor=copy.prepare("SELECT id FROM users WHERE id=? AND role_id='SUPERADMIN'").get(actor)?.id??null;
   copy.prepare('UPDATE user_sessions SET revoked_at=? WHERE revoked_at IS NULL').run(at);
   // User requested monitoring only; never turn on compulsory device approval during recovery.
   copy.prepare('UPDATE device_policy SET enforce=0,updated_at=?,updated_by=? WHERE id=1').run(at,targetActor);
   copy.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,after_json,created_at) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),targetActor,'SUPERADMIN','system.backup.restored','backup',id,JSON.stringify({prior,deviceApproval:false}),at);
   copy.exec('COMMIT');
  }catch(e){copy.exec('ROLLBACK');throw e;}
  validate(copy,expected);copy.close();copy=null;assertNoSides(stage);const fd=openSync(stage,'r+');try{fsyncSync(fd);}finally{closeSync(fd);}
  if(db){const result=db.prepare('PRAGMA wal_checkpoint(TRUNCATE)').get();if(result.busy)throw Error('Database masih dipakai.');db.close();db=null;assertNoSides(target);}
  // Rename staged, validated file on the same volume—never delete the live file first.
  renameSync(stage,target);createdStage=false;
  return {restored:id,priorBackup:prior};
 }finally{source?.close();copy?.close();db?.close();if(createdStage){rmSync(stage,{force:true});for(const s of sides)rmSync(stage+s,{force:true});}}
}
