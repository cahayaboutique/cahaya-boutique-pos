import {syncService} from './cloud-sync.mjs';
import {backupService} from './backup.mjs';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {existsSync} from 'node:fs';
import {openDb} from './database.mjs';
import {createApi} from './api.mjs';
import {makeUiHandler} from './ui-static.mjs';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const isProd=process.env.NODE_ENV==='production';
const target=process.env.CB_DB_PATH
  ?resolve(process.env.CB_DB_PATH)
  :resolve(root,'database/data/cahaya-dev.sqlite');

if(!existsSync(target))throw Error('Database not found; run migration first');

const staticHandler=makeUiHandler(resolve(root,'frontend/public'));
const db=openDb(target);

if(!db.prepare("SELECT 1 FROM schema_migrations WHERE name='023_inventory_sync.sql'").get()){
  db.close();
  throw Error('Apply migrations through 023 first');
}

const backups=backupService(db,{dir:resolve(root,'backups/database'),migrations:resolve(root,'database/migrations'),automatic:true});
const sync=syncService(db);

const allowedHosts=(process.env.CB_ALLOWED_HOSTS||'')
  .split(',')
  .map(s=>s.trim())
  .filter(Boolean);

const allowedOrigins=(process.env.CB_ALLOWED_ORIGINS||'')
  .split(',')
  .map(s=>s.trim())
  .filter(Boolean);

const trustProxy=process.env.CB_TRUST_PROXY==='1'||isProd;
const cookieSecure=process.env.CB_COOKIE_SECURE==='1'||isProd;

const server=createApi(db,{
  staticHandler,
  backups,
  sync,
  allowedHosts,
  allowedOrigins,
  trustProxy,
  cookieSecure,
});

let backupTimer,initialBackup,syncTimer,initialSync;

server.once('listening',()=>{
  initialBackup=setTimeout(()=>backups.tick(),1000);
  backupTimer=setInterval(()=>backups.tick(),600000);
  initialSync=setTimeout(()=>sync.tick(),1500);
  syncTimer=setInterval(()=>sync.tick(),15000);
});

server.once('close',()=>{
  clearTimeout(initialBackup);
  clearInterval(backupTimer);
  clearTimeout(initialSync);
  clearInterval(syncTimer);
});

server.on('error',e=>{
  console.error(e.message);
  db.close();
  process.exitCode=1;
});

const port=Number(process.env.PORT||4310);
const host=process.env.CB_HOST||'127.0.0.1';

server.listen(port,host,()=>console.log(CAHAYA BOUTIQUE POS: http://${host}:${port}/));

for(const sig of ['SIGINT','SIGTERM']){
  process.once(sig,()=>server.close(async()=>{await sync.stop();db.close();}));
}
