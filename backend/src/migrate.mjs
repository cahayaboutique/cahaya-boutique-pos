import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';
import { mkdirSync, existsSync } from 'node:fs';
import { openDb, migrate } from './database.mjs';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
if (process.env.NODE_ENV === 'production') throw Error('Development only');
if (!existsSync(resolve(root,'.gitignore'))) throw Error('Missing project .gitignore');
const target=resolve(root,'database/data/cahaya-dev.sqlite');
mkdirSync(dirname(target),{recursive:true});
const db=openDb(target);
try{
  console.log('DEV DATABASE:',target);
  console.log('SQLite:',db.prepare('SELECT sqlite_version() AS version').get().version);
  console.log('Migration applied:',migrate(db,resolve(root,'database/migrations')));
  console.log('Roles:',db.prepare('SELECT id FROM roles ORDER BY id').all().map(r=>r.id).join(', '));
  const ic=db.prepare('PRAGMA integrity_check').all();
  if(ic.length!==1||ic[0].integrity_check!=='ok') throw Error('Integrity check failed');
  console.log('Integrity: ok');
  console.log('CORE DATABASE READY - DEVELOPMENT ONLY');
} finally {db.close();}
