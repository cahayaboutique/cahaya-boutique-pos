import readline from 'node:readline/promises';
import {emitKeypressEvents} from 'node:readline';
import {fileURLToPath} from 'node:url';
import {resolve,dirname} from 'node:path';
import {existsSync} from 'node:fs';
import {openDb} from './database.mjs';
import {createBootstrap} from './auth.mjs';
const role=process.argv[2], stdin=process.stdin, stdout=process.stdout;
if(!stdin.isTTY||!stdout.isTTY||!['SUPERADMIN','ADMIN'].includes(role)||process.env.NODE_ENV==='production')throw Error('Use interactive development terminal: node src/bootstrap.mjs SUPERADMIN or ADMIN');
const root=resolve(dirname(fileURLToPath(import.meta.url)),'../..');
const path=resolve(root,'database/data/cahaya-dev.sqlite');
if(!existsSync(path))throw Error('Apply migrations first');
function secret(prompt){
 return new Promise((resolve,reject)=>{
  let s='';stdout.write(prompt);emitKeypressEvents(stdin);stdin.setRawMode(true);stdin.resume();
  function done(error){stdin.removeListener('keypress',key);stdin.setRawMode(false);stdin.pause();stdout.write('\n');error?reject(error):resolve(s);}
  function key(str,k={}){
   if(k.ctrl&&k.name==='c')return done(Error('Cancelled'));
   if(k.name==='return'||k.name==='enter')return done();
   if(k.name==='backspace'){s=Array.from(s).slice(0,-1).join('');return;}
   if(str&&!k.ctrl&&!k.meta&&!/[\x00-\x1f\x7f]/.test(str)&&Buffer.byteLength(s+str)<=128)s+=str;
  }
  stdin.on('keypress',key);
 });
}
const rl=readline.createInterface({input:stdin,output:stdout});
let username,fullName;
try{username=await rl.question('Username: ');fullName=await rl.question('Full name: ');}finally{rl.close();}
const password=await secret('Password (hidden, min 5 chars, local development): ');
const confirmation=await secret('Repeat password (hidden): ');
if(password!==confirmation)throw Error('Passwords differ');
const db=openDb(path);
try{const user=createBootstrap(db,{username,fullName,password,role});console.log('ACCOUNT CREATED:',user.username,user.role);}finally{db.close();}
