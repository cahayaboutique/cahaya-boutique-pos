import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {existsSync} from 'node:fs';
import {openDb} from './database.mjs';
import {createApi} from './api.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const target=resolve(root,'database/data/cahaya-dev.sqlite');
if(process.env.NODE_ENV==='production'||!existsSync(target))throw Error('Development database required; run migration first');
const db=openDb(target);
if(!db.prepare("SELECT 1 FROM schema_migrations WHERE name='002_auth_permissions.sql'").get()){db.close();throw Error('Apply migration 002 first');}
const server=createApi(db);
server.on('error',e=>{console.error(e.message);db.close();process.exitCode=1;});
server.listen(4310,'127.0.0.1',()=>console.log('CAHAYA BOUTIQUE DEV API: http://127.0.0.1:4310/api/health'));
for(const sig of ['SIGINT','SIGTERM'])process.once(sig,()=>server.close(()=>{db.close();}));
