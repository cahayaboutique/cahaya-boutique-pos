import {randomUUID} from 'node:crypto';
import {existsSync,statSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {basename} from 'node:path';
import {verifyPassword} from './auth.mjs';
export const confirmation='RESET DATA UJI';
const tables=['notification_reads','cash_drawer_movements','stock_opname_items','stock_opnames','pos_hold_items','pos_holds','sale_return_prints','sale_return_settlements','sale_returns','faktur_print_requests','purchase_faktur_items','purchase_faktur_codes','pos_receipt_codes','pos_payments','pos_sale_items','pos_sales','cash_shifts','purchase_items','purchases','stock_movements','stock_corrections','variant_archives','product_archives','product_variants','products','suppliers','sync_queue'];
const preserved=['roles','permissions','role_permissions','users','user_profiles','staff_avatars','archived_accounts','devices','device_policy','user_sessions','receipt_printer_settings','internal_barcode_counter','audit_logs','schema_migrations'];
const q=s=>'"'+s.replaceAll('"','""')+'"';
const count=(db,t)=>db.prepare('SELECT count(*) AS n FROM '+q(t)).get().n;
const integrity=db=>db.prepare('PRAGMA integrity_check').get().integrity_check==='ok'&&db.prepare('PRAGMA foreign_key_check').all().length===0;
export function demoCounts(db){return Object.fromEntries(tables.map(t=>[t,count(db,t)]));}
export function authenticateDeveloper(db,username,password){
 const u=db.prepare("SELECT id,username,password_hash FROM users WHERE username=? COLLATE NOCASE AND role_id='SUPERADMIN' AND active=1 AND NOT EXISTS(SELECT 1 FROM archived_accounts a WHERE a.user_id=users.id)").get(username);
 if(!u||!verifyPassword(password,u.password_hash))throw Error('Autentikasi Superadmin gagal.');
 return u.id;
}
function verifySchema(db){
 const tablesPresent=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(x=>x.name).sort();
 if(JSON.stringify(tablesPresent)!==JSON.stringify([...tables,...preserved].sort()))throw Error('Struktur database tidak dikenal. Reset ditolak.');
 const migrations=db.prepare('SELECT name FROM schema_migrations ORDER BY name').all();
 if(migrations.length!==23||migrations.at(-1)?.name!=='023_inventory_sync.sql')throw Error('Versi database bukan development schema 001–023.');
 if(db.prepare("SELECT 1 FROM sync_queue WHERE attempt_count>0 OR status IN ('sending','acked') LIMIT 1").get())throw Error('Ada data pernah/ sedang disinkronkan. Reset lokal ditolak.');
 if(!integrity(db))throw Error('Database tidak lolos pemeriksaan integritas.');
}
export function resetDemo(db,{username,password,confirm,backupFile}){
 if(process.env.NODE_ENV==='production')throw Error('Reset dilarang di mode production.');
 if(confirm!==confirmation)throw Error('Konfirmasi reset tidak cocok. Tidak ada data diubah.');
 const actor=authenticateDeveloper(db,username,password);verifySchema(db);
 if(typeof backupFile!=='string'||existsSync(backupFile))throw Error('Lokasi backup harus file baru.');
 const before=demoCounts(db),version=db.prepare('PRAGMA data_version').get().data_version;
 // A complete, consistent backup, including any WAL data, before destructive changes.
 db.prepare('VACUUM INTO ?').run(backupFile);
 const copy=new DatabaseSync(backupFile,{readOnly:true});
 try{if(!integrity(copy)||JSON.stringify(demoCounts(copy))!==JSON.stringify(before)||count(copy,'users')!==count(db,'users'))throw Error('Backup gagal diverifikasi. Reset ditolak.');}finally{copy.close();}
 if(!statSync(backupFile).size)throw Error('Backup kosong.');
 db.exec('BEGIN IMMEDIATE');
 try{
  if(db.prepare('PRAGMA data_version').get().data_version!==version)throw Error('Database berubah saat backup. Reset ditolak; hentikan server dahulu.');
  verifySchema(db);
  // Only during this explicit offline maintenance transaction; restore original trigger SQL before commit.
  const triggers=db.prepare("SELECT name,tbl_name,sql FROM sqlite_schema WHERE type='trigger'").all().filter(x=>tables.includes(x.tbl_name)||x.name==='audit_no_delete');
  for(const t of triggers)db.exec('DROP TRIGGER '+q(t.name));
  for(const t of tables)db.exec('DELETE FROM '+q(t));
  db.exec("DELETE FROM audit_logs WHERE action LIKE 'inventory.%' OR action LIKE 'supplier.%' OR action LIKE 'purchase.%' OR action LIKE 'pos.%' OR action LIKE 'faktur.%' OR action LIKE 'return.%'");
  for(const t of triggers)db.exec(t.sql);
  db.prepare('UPDATE user_sessions SET revoked_at=? WHERE revoked_at IS NULL').run(new Date().toISOString());
  db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(randomUUID(),actor,'SUPERADMIN','system.demo_reset','development_database','cahaya-dev',JSON.stringify({removed:before,backup:basename(backupFile)}),'Reset data simulasi yang dikonfirmasi',new Date().toISOString());
  const after=demoCounts(db);
  if(Object.values(after).some(Boolean)||!integrity(db))throw Error('Pemeriksaan setelah reset gagal.');
  db.exec('COMMIT');return {before,after,backupFile};
 }catch(e){db.exec('ROLLBACK');throw e;}
}
