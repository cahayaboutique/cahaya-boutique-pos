import readline from 'node:readline/promises';
import {emitKeypressEvents} from 'node:readline';
import {resolve,dirname,basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {createServer} from 'node:net';
import {restoreDatabase,restoreConfirmation} from './restore-core.mjs';
const stdin=process.stdin,stdout=process.stdout;
if(!stdin.isTTY||!stdout.isTTY||process.env.NODE_ENV==='production')throw Error('Restore hanya melalui CMD interaktif development.');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..'),target=resolve(root,'database/data/cahaya-dev.sqlite');
if(basename(root).toUpperCase()!=='CAHAYA-BOUTIQUE-POS')throw Error('Folder proyek tidak valid.');
const lock=createServer(s=>s.destroy());
try{await new Promise((res,rej)=>{lock.once('error',rej);lock.listen(4310,'127.0.0.1',res);});}catch{throw Error('Hentikan server dan seluruh proses POS terlebih dahulu.');}
function secret(prompt){return new Promise((resolve,reject)=>{let s='';stdout.write(prompt);emitKeypressEvents(stdin);stdin.setRawMode(true);stdin.resume();function done(err){stdin.removeListener('keypress',key);stdin.setRawMode(false);stdin.pause();stdout.write('\n');err?reject(err):resolve(s);}function key(str,k={}){if(k.ctrl&&k.name==='c')return done(Error('Dibatalkan'));if(k.name==='return'||k.name==='enter')return done();if(k.name==='backspace'){s=Array.from(s).slice(0,-1).join('');return;}if(str&&!k.ctrl&&!k.meta&&!/[\x00-\x1f\x7f]/.test(str)&&Buffer.byteLength(s+str)<=128)s+=str;}stdin.on('keypress',key);});}
try {
 console.log('PERINGATAN: restore mengganti isi database dengan snapshot lama. Data setelah waktu backup tidak ikut dipulihkan. Semua sesi dicabut. Program dan desain tetap.');
 console.log(existsSync(target)?'Masukkan akun Superadmin database saat ini. Backup sebelum restore dibuat otomatis.':'Database tidak ditemukan. Masukkan akun Superadmin yang ada di backup.');
 const rl=readline.createInterface({input:stdin,output:stdout});let id,username,confirm;
 try{id=(await rl.question('ID backup (salin dari dashboard atau nama folder): ')).trim();username=await rl.question('Username Superadmin: ');confirm=await rl.question('Ketik '+restoreConfirmation+' untuk lanjut: ');}finally{rl.close();}
 if(confirm!==restoreConfirmation)console.log('Dibatalkan, tidak ada data diubah.');else{
 const password=await secret('Password Superadmin (tersembunyi): ');
 const r=restoreDatabase({target,dir:resolve(root,'backups/database'),migrations:resolve(root,'database/migrations'),id,username,password,confirm});
 console.log('RESTORE BERHASIL:',r);console.log('Mulai server kembali lalu login dengan akun sesuai snapshot. Periksa stok, shift dan transaksi sebelum melanjutkan.');
 }
}finally{await new Promise(r=>lock.close(r));}
