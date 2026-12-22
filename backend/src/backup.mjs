import {DatabaseSync} from 'node:sqlite';
import {randomUUID,createHash} from 'node:crypto';
import {mkdirSync,existsSync,readdirSync,lstatSync,statSync,readFileSync,writeFileSync,openSync,readSync,closeSync,fsyncSync,renameSync,rmSync,realpathSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {openDb,migrate} from './database.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
const DAY=86400000;
const validId=id=>typeof id==='string'&&/^CB-(?:manual|auto|before-restore)-[0-9TZ-]{24}-[a-f0-9]{8}$/.test(id);
const assertDev=()=>{if(process.env.NODE_ENV==='production')throw Error('Development only');};
function regular(p){const s=lstatSync(p);if(!s.isFile()||s.isSymbolicLink())throw Error('File backup tidak valid.');return s;}
function directory(p){const s=lstatSync(p);if(!s.isDirectory()||s.isSymbolicLink()||realpathSync(p)!==resolve(p))throw Error('Folder backup tidak valid.');}
function hash(p){regular(p);const fd=openSync(p,'r'),h=createHash('sha256'),buf=Buffer.alloc(1024*1024);try{let n;while((n=readSync(fd,buf,0,buf.length,null)))h.update(buf.subarray(0,n));return h.digest('hex');}finally{closeSync(fd);}}
function sync(p){const fd=openSync(p,'r+');try{fsyncSync(fd);}finally{closeSync(fd);}}
const schema=db=>JSON.stringify(db.prepare("SELECT type,name,tbl_name,sql FROM sqlite_schema WHERE name NOT LIKE 'sqlite_%' ORDER BY type,name").all());
const history=db=>JSON.stringify(db.prepare('SELECT name,checksum FROM schema_migrations ORDER BY name').all());
export function expectedSchema(migrations,through=null){const db=openDb(':memory:');try{migrate(db,migrations,{through});const version=db.prepare('SELECT name FROM schema_migrations ORDER BY name DESC LIMIT 1').get().name.slice(0,3);return {schema:schema(db),history:history(db),version};}finally{db.close();}}
export function validate(db,expected){
 if(schema(db)!==expected.schema||history(db)!==expected.history)throw Error('Skema atau versi migrasi berbeda.');
 const rows=db.prepare('PRAGMA integrity_check').all();
 if(rows.length!==1||rows[0].integrity_check!=='ok'||db.prepare('PRAGMA foreign_key_check').all().length)throw Error('Integritas database gagal.');
}
export function validateFile(file,expected){regular(file);for(const s of ['-wal','-shm','-journal'])if(existsSync(file+s))throw Error('Backup bukan snapshot mandiri.');const db=new DatabaseSync(file,{readOnly:true});try{validate(db,expected);}finally{db.close();}}
function audit(db,a,action,id,detail){db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,after_json,created_at) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),a?.id??null,a?.role_id??null,action,'backup',id,JSON.stringify(detail),new Date().toISOString());}
export function backupService(db,{dir,migrations,automatic=false}){
 assertDev();dir=resolve(dir);const expected=expectedSchema(migrations),legacy=expected.version==='023'?expectedSchema(migrations,'022'):null;
 let lastAttempt=0;
 function permit(a){if(a?.role_id!=='SUPERADMIN'||!a.permissions?.includes('system.health.read'))throw fail(403,'forbidden');}
 function ensure(){mkdirSync(dir,{recursive:true});directory(dir);}
 function read(id){if(!validId(id))throw fail(400,'ID backup tidak valid.');directory(dir);const folder=join(dir,id);directory(folder);const path=join(folder,'manifest.json');if(regular(path).size>8192)throw Error('Manifest tidak valid.');const m=JSON.parse(readFileSync(path,'utf8'));const file=join(folder,'database.sqlite'),size=regular(file).size;
  if(m.id!==id||m.format!==1||!['manual','auto','before-restore'].includes(m.kind)||!Number.isFinite(Date.parse(m.createdAt))||!Number.isSafeInteger(m.bytes)||m.bytes!==size||!/^[a-f0-9]{64}$/.test(m.sha256)||(![expected.version,legacy?.version].filter(Boolean).includes(m.schemaVersion)))throw Error('Metadata backup tidak valid.');
  return {m,file};
 }
 function listRaw(){if(!existsSync(dir))return [];directory(dir);return readdirSync(dir).filter(validId).sort().map(id=>{try{return {...read(id).m,available:true};}catch{return {id,available:false};}}).sort((a,b)=>(b.createdAt??'').localeCompare(a.createdAt??'')||b.id.localeCompare(a.id));}
 function create(kind,a=null){
  assertDev();if(!['manual','auto','before-restore'].includes(kind))throw Error('Jenis backup tidak valid.');
  const at=new Date().toISOString(),id='CB-'+kind+'-'+at.replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8),tmp=join(dir,'.partial-'+id),folder=join(dir,id);let made=false;
  try{ensure();mkdirSync(tmp);made=true;const file=join(tmp,'database.sqlite');db.prepare('VACUUM INTO ?').run(file);validateFile(file,expected);sync(file);
   const m={format:1,id,kind,createdAt:at,bytes:statSync(file).size,sha256:hash(file),schemaVersion:expected.version};
   const mp=join(tmp,'manifest.json');writeFileSync(mp,JSON.stringify(m,null,2),{flag:'wx',mode:0o600});sync(mp);renameSync(tmp,folder);made=false;
   audit(db,a,'system.backup.succeeded',id,{kind,bytes:m.bytes});return m;
  }catch(e){if(made)rmSync(tmp,{recursive:true,force:true});try{audit(db,a,'system.backup.failed',id,{kind,code:e.code??'validation_failed'});}catch{}throw e;}
 }
 function verify(id){const {m,file}=read(id);if(hash(file)!==m.sha256)throw Error('Checksum backup tidak cocok.');validateFile(file,m.schemaVersion===expected.version?expected:legacy);return {m,file};}
 function tick(now=Date.now()){if(!automatic||now-lastAttempt<600000)return;lastAttempt=now;let list;try{list=listRaw();}catch{list=[];}try{const last=list.find(x=>x.available&&x.schemaVersion===expected.version);if(last&&now-Date.parse(last.createdAt)<DAY&&now>=Date.parse(last.createdAt))return;create('auto');}catch(e){console.error('Backup otomatis gagal:',e.code??e.message);}}
 function summary(){let list=[],storageError=false;try{list=listRaw();}catch{storageError=true;}const recent=db.prepare("SELECT action,created_at FROM audit_logs WHERE action IN ('system.backup.failed','system.backup.succeeded') ORDER BY created_at DESC,id DESC LIMIT 1").get();return {automatic,count:list.length,last:list.find(x=>x.available)??null,storageError,recent:recent??null};}
 return {create,verify,listRaw,tick,summary,expected,list(a,page=1){permit(a);const entries=listRaw(),pages=Math.max(1,Math.ceil(entries.length/20));page=Math.max(1,Math.min(pages,Number.isSafeInteger(page)?page:1));return {...summary(),page,pages,rows:entries.slice((page-1)*20,page*20)};},manual(a){permit(a);try{return create('manual',a);}catch{throw fail(500,'Backup gagal. Periksa kapasitas disk dan folder backups.');}},check(a,id){permit(a);try{return {id:verify(id).m.id,verified:true};}catch{throw fail(400,'Backup gagal diverifikasi atau tidak ditemukan.');}}};
}
