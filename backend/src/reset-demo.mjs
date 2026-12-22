import readline from 'node:readline/promises';
import {emitKeypressEvents} from 'node:readline';
import {resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {existsSync,mkdirSync,realpathSync} from 'node:fs';
import {createServer} from 'node:net';
import {randomUUID} from 'node:crypto';
import {openDb} from './database.mjs';
import {demoCounts,resetDemo,confirmation} from './reset-demo-core.mjs';
const stdin=process.stdin,stdout=process.stdout;
if(!stdin.isTTY||!stdout.isTTY||process.env.NODE_ENV==='production')throw Error('Reset hanya melalui CMD interaktif development.');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),file=resolve(root,'database/data/cahaya-dev.sqlite');
if(basename(root).toUpperCase()!=='CAHAYA-BOUTIQUE-POS'||!existsSync(file)||realpathSync(file)!==file)throw Error('Database development yang benar tidak ditemukan.');
const lock=createServer(s=>s.destroy());
try{await new Promise((res,rej)=>{lock.once('error',rej);lock.listen(4310,'127.0.0.1',res);});}catch{throw Error('Server masih aktif atau port 4310 digunakan. Hentikan server dengan Ctrl+C.');}
function secret(prompt){return new Promise((resolve,reject)=>{let s='';stdout.write(prompt);emitKeypressEvents(stdin);stdin.setRawMode(true);stdin.resume();function done(err){stdin.removeListener('keypress',key);stdin.setRawMode(false);stdin.pause();stdout.write('\n');err?reject(err):resolve(s);}function key(str,k={}){if(k.ctrl&&k.name==='c')return done(Error('Dibatalkan'));if(k.name==='return'||k.name==='enter')return done();if(k.name==='backspace'){s=Array.from(s).slice(0,-1).join('');return;}if(str&&!k.ctrl&&!k.meta&&!/[\x00-\x1f\x7f]/.test(str)&&Buffer.byteLength(s+str)<=128)s+=str;}stdin.on('keypress',key);});}
let db;
try{
 db=openDb(file);
 console.log('DATABASE UJI:',file);console.table(demoCounts(db));
 console.log('SEMUA produk, stok, supplier, pembelian, penjualan, retur, shift, dan antrean uji akan dikosongkan. Akun, avatar, printer, perangkat, program dan penomoran faktur tetap dipertahankan. Semua sesi login dicabut. Backup lengkap dibuat dahulu.');
 const rl=readline.createInterface({input:stdin,output:stdout});let username,confirm;
 try{username=await rl.question('Username Superadmin: ');confirm=await rl.question('Ketik '+confirmation+' untuk melanjutkan (selain itu batal): ');}finally{rl.close();}
 if(confirm!==confirmation){console.log('Dibatalkan. Data tidak berubah.');}else{
 const password=await secret('Password Superadmin (tersembunyi): ');
 const dir=resolve(root,'backups','demo-reset');mkdirSync(dir,{recursive:true});
 const file=resolve(dir,'sebelum-reset-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+randomUUID().slice(0,8)+'.sqlite');
 const result=resetDemo(db,{username,password,confirm,backupFile:file});console.log('RESET DATA UJI BERHASIL. Backup:',result.backupFile);console.table(result.after);console.log('Tutup semua tab POS lama, restart server, lalu login ulang.');}
}finally{db?.close();await new Promise(r=>lock.close(r));}
