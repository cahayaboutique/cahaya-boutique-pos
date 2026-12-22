import readline from 'node:readline/promises';
import {emitKeypressEvents} from 'node:readline';
import {resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {existsSync,realpathSync} from 'node:fs';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import {openDb} from './database.mjs';
import {authenticateDeveloper} from './reset-demo-core.mjs';
const stdin=process.stdin,stdout=process.stdout;
if(!stdin.isTTY||!stdout.isTTY||process.env.NODE_ENV==='production')throw Error('Pemulihan hanya melalui CMD interaktif development.');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),file=resolve(root,'database/data/cahaya-dev.sqlite');
if(basename(root).toUpperCase()!=='CAHAYA-BOUTIQUE-POS'||!existsSync(file)||realpathSync(file)!==file)throw Error('Database development yang benar tidak ditemukan.');
const lock=createServer(s=>s.destroy());
try{await new Promise((res,rej)=>{lock.once('error',rej);lock.listen(4310,'127.0.0.1',res);});}catch{throw Error('Hentikan server dengan Ctrl+C dahulu.');}
function secret(prompt){return new Promise((resolve,reject)=>{let s='';stdout.write(prompt);emitKeypressEvents(stdin);stdin.setRawMode(true);stdin.resume();function done(err){stdin.removeListener('keypress',key);stdin.setRawMode(false);stdin.pause();stdout.write('\n');err?reject(err):resolve(s);}function key(str,k={}){if(k.ctrl&&k.name==='c')return done(Error('Dibatalkan'));if(k.name==='return'||k.name==='enter')return done();if(k.name==='backspace'){s=Array.from(s).slice(0,-1).join('');return;}if(str&&!k.ctrl&&!k.meta&&!/[\x00-\x1f\x7f]/.test(str)&&Buffer.byteLength(s+str)<=128)s+=str;}stdin.on('keypress',key);});}
let db;
try{const rl=readline.createInterface({input:stdin,output:stdout});let username,confirm;try{username=await rl.question('Username Superadmin: ');confirm=await rl.question('Ketik PULIHKAN PERANGKAT untuk kembali ke mode pemantauan dan mencabut seluruh sesi: ');}finally{rl.close();}
 if(confirm!=='PULIHKAN PERANGKAT'){console.log('Dibatalkan.');}else{const password=await secret('Password Superadmin (tersembunyi): ');db=openDb(file);
 if(!db.prepare("SELECT 1 FROM schema_migrations WHERE name='022_device_management.sql'").get())throw Error('Migrasi perangkat belum tersedia.');
 const id=authenticateDeveloper(db,username,password),at=new Date().toISOString();db.exec('BEGIN IMMEDIATE');try{db.prepare('UPDATE device_policy SET enforce=0,updated_at=?,updated_by=? WHERE id=1').run(at,id);db.prepare('UPDATE user_sessions SET revoked_at=? WHERE revoked_at IS NULL').run(at);db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(randomUUID(),id,'SUPERADMIN','device.recovery','device','policy','{"enforce":false}','Pemulihan lokal terautentikasi',at);db.exec('COMMIT');}catch(e){db.exec('ROLLBACK');throw e;}console.log('Mode pemantauan aktif. Semua sesi dicabut. Registrasi browser baru setelah restart; tidak ada data penjualan dihapus.');}
}finally{db?.close();await new Promise(r=>lock.close(r));}
