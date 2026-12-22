import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export function openDb(path) {
  const db = new DatabaseSync(path);
  try {
    db.exec('PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;');
    if (path !== ':memory:') db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL;');
    return db;
  } catch (error) { db.close(); throw error; }
}
export function migrate(db, dir,{through=null}={}) {
  const files = readdirSync(dir).filter(s => /^\d{3}_[a-z0-9_]+\.sql$/.test(s)&&(!through||s.slice(0,3)<=through)).sort();
  if (!files.length) throw Error('No migrations found');
  const versions = files.map(s=>s.slice(0,3));
  if (new Set(versions).size !== versions.length) throw Error('Duplicate migration version');
  const migrations = files.map(name=>{
    const raw = readFileSync(join(dir,name));
    // Canonicalize line endings (Git on Windows can check out CRLF).
    const sql = raw.toString('utf8').replace(/\r\n/g,'\n');
    return { name, sql, hash:createHash('sha256').update(sql).digest('hex') };
  });
  db.exec('BEGIN IMMEDIATE');
  try {
    const tables = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all();
    if (tables.length && !tables.some(t=>t.name==='schema_migrations')) throw Error('Existing database without migration history; refused');
    db.exec('CREATE TABLE IF NOT EXISTS schema_migrations (name TEXT PRIMARY KEY, checksum TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT;');
    const history = db.prepare('SELECT name, checksum FROM schema_migrations ORDER BY name').all();
    for (const [i,row] of history.entries()) {
      if (migrations[i]?.name!==row.name || migrations[i]?.hash!==row.checksum) throw Error('Migration history mismatch: '+row.name);
    }
    const applied=[];
    const record=db.prepare('INSERT INTO schema_migrations VALUES (?,?,?)');
    for (const m of migrations.slice(history.length)) {
      db.exec(m.sql); record.run(m.name,m.hash,new Date().toISOString()); applied.push(m.name);
    }
    const fk = db.prepare('PRAGMA foreign_key_check').all();
    if(fk.length) throw Error('Foreign key violations');
    db.exec('COMMIT'); return applied;
  } catch(e) { db.exec('ROLLBACK'); throw e; }
}
