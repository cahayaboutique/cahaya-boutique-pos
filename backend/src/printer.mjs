import {randomUUID} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join} from 'node:path';
const run=promisify(execFile),fail=(status,message)=>Object.assign(Error(message),{status});
export const defaults=Object.freeze({printer_name:'Cahaya Kasir',connection:'USB',paper_width:80,page_profile:'POS80',font_size:11});
export function requireDeveloper(a){if(a?.role_id!=='SUPERADMIN')throw fail(403,'forbidden');}
export function readPrinter(db){return db.prepare('SELECT printer_name,connection,paper_width,page_profile,font_size,updated_at FROM receipt_printer_settings WHERE id=1').get();}
export function savePrinter(db,a,input){
 requireDeveloper(a);
 const v=input?.reset===true?defaults:input;
 if(!v||typeof v.printer_name!=='string'||!v.printer_name.trim()||v.printer_name.trim().length>150||/[\x00-\x1f]/.test(v.printer_name)||!['USB','BLUETOOTH'].includes(v.connection)||![58,80].includes(v.paper_width)||!['POS80','STANDARD'].includes(v.page_profile)||!Number.isInteger(v.font_size)||v.font_size<10||v.font_size>13)throw fail(400,'Pengaturan printer tidak valid.');
 if(v.paper_width===58&&v.page_profile==='POS80')throw fail(400,'Profil POS-80 hanya untuk kertas 80 mm.');
 db.exec('BEGIN IMMEDIATE');try{
  const before=readPrinter(db),at=new Date().toISOString();
  db.prepare('UPDATE receipt_printer_settings SET printer_name=?,connection=?,paper_width=?,page_profile=?,font_size=?,updated_at=?,updated_by=? WHERE id=1').run(v.printer_name.trim(),v.connection,v.paper_width,v.page_profile,v.font_size,at,a.id);
  const after=readPrinter(db);
  db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(randomUUID(),a.id,a.role_id,'printer.settings.updated','printer','1',JSON.stringify(before),JSON.stringify(after),at);
  db.exec('COMMIT');return after;
 }catch(e){db.exec('ROLLBACK');throw e;}
}
let inFlight=null;
export async function printerQueues(a){
 requireDeveloper(a);
 if(process.platform!=='win32')return {available:false,printers:[],message:'Deteksi printer hanya tersedia pada server Windows.'};
 if(!inFlight)inFlight=(async()=>{
  try{
   const ps=join(process.env.SystemRoot||'C:\\Windows','System32','WindowsPowerShell','v1.0','powershell.exe');
   const cmd="[Console]::OutputEncoding=[System.Text.UTF8Encoding]::new($false); $ErrorActionPreference='Stop'; @(Get-Printer | Select-Object Name,DriverName,PortName,PrinterStatus) | ConvertTo-Json -Compress";
   const {stdout}=await run(ps,['-NoProfile','-NonInteractive','-Command',cmd],{windowsHide:true,timeout:7000,maxBuffer:512*1024,encoding:'utf8'});
   const data=stdout.trim()?JSON.parse(stdout):[],list=Array.isArray(data)?data:[data];
   return {available:true,printers:list.filter(x=>typeof x?.Name==='string').slice(0,100).map(x=>({name:x.Name,driver:String(x.DriverName??''),port:String(x.PortName??''),status:String(x.PrinterStatus??'')})),message:'Daftar antrean Windows, bukan bukti printer fisik tersambung.'};
  }catch{return {available:false,printers:[],message:'Daftar printer Windows tidak dapat dibaca. Masukkan nama printer secara manual.'};}
 })().finally(()=>{inFlight=null;});
 return inFlight;
}
export function testReceipt(a){requireDeveloper(a);return {type:'test',header:{faktur_no:'TEST-CB-001',created_at:new Date().toISOString(),actor:'Superadmin',total:42000,paid:50000,change_due:8000,method:'CASH'},items:[{name:'Contoh barang dengan nama panjang untuk uji susunan teks',size:'M',color:'HITAM',quantity:2,unit_price:21000,subtotal:42000}],print_count:0};}
