import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createApi} from '../src/api.mjs';
import {readPrinter,savePrinter,testReceipt,defaults,printerQueues} from '../src/printer.mjs';
test('Printer settings persist, validate input, restrict changes and test data, audit changes',async()=>{
 const db=openDb(':memory:');let server;
 try{
  migrate(db,fileURLToPath(new URL('../../database/migrations/',import.meta.url)));
  const password='test-only-passphrase';createBootstrap(db,{username:'dev',fullName:'Dev',password,role:'SUPERADMIN'});
  const actor={id:db.prepare("SELECT id FROM users WHERE username='dev'").get().id,role_id:'SUPERADMIN'};
  assert.equal(readPrinter(db).page_profile,'POS80');
  assert.throws(()=>savePrinter(db,{role_id:'KASIR'},defaults),{status:403});
  assert.throws(()=>savePrinter(db,actor,{...defaults,paper_width:58}),{status:400});
  assert.throws(()=>savePrinter(db,actor,{...defaults,font_size:99}),{status:400});
  assert.throws(()=>testReceipt({role_id:'ADMIN'}),{status:403});
  await assert.rejects(printerQueues({role_id:'STOKER'}),{status:403});
  const changed=savePrinter(db,actor,{...defaults,printer_name:'Bluetooth Test',connection:'BLUETOOTH',paper_width:58,page_profile:'STANDARD',font_size:10});
  assert.equal(changed.connection,'BLUETOOTH');assert.equal(readPrinter(db).paper_width,58);
  assert.equal(db.prepare("SELECT COUNT(*) AS n FROM audit_logs WHERE action='printer.settings.updated'").get().n,1);
  assert.equal(testReceipt(actor).type,'test');assert.equal(db.prepare('SELECT COUNT(*) AS n FROM pos_sales').get().n,0);
  server=createApi(db);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
  const req=(path,headers={},data)=>fetch(base+path,{headers:{...headers,...(data===undefined?{}:{'Content-Type':'application/json'})},...(data===undefined?{}:{method:'POST',body:JSON.stringify(data)})});
  assert.equal((await req('/api/printer/settings')).status,401);
  const token=async username=>{const r=await req('/api/auth/login',{},{username,password});assert.equal(r.status,200);return {Cookie:r.headers.get('set-cookie').split(';')[0]};};
  const dev=await token('dev');assert.equal((await req('/api/printer/settings',dev)).status,200);
  assert.equal((await req('/api/owner/staff',dev,{username:'cash',fullName:'Cash',password,role:'KASIR'})).status,201);const cash=await token('cash');
  assert.equal((await req('/api/printer/settings',cash)).status,200);assert.equal((await req('/api/printer/settings',cash,defaults)).status,403);
  assert.equal((await req('/api/printer/queues',cash)).status,403);assert.equal((await req('/api/printer/test',cash)).status,403);
  assert.equal((await req('/api/printer/test',dev)).status,200);assert.equal((await req('/api/printer/settings',dev,{reset:true})).status,200);
  assert.equal(readPrinter(db).printer_name,defaults.printer_name);
 }finally{if(server)await new Promise(r=>server.close(r));db.close();}
});
