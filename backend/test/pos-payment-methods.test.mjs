import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {mkdtempSync,cpSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createProduct,createVariant,receiveStock} from '../src/inventory.mjs';
import {openShift,shiftStatus,checkout,closeShift} from '../src/pos.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
test('Five payment methods, manual confirmation, unique reference, cash reconciliation, WIB date, and retry',()=>{
 const db=openDb(':memory:');
 try{
  migrate(db,migrations);createBootstrap(db,{username:'dev',fullName:'Developer',password:'test-only-passphrase',role:'SUPERADMIN'});
  const id=db.prepare("SELECT id FROM users WHERE username='dev'").get().id;
  const actor={id,role_id:'SUPERADMIN',permissions:['inventory.write','barcode.manage','pos.sell']};
  const p=createProduct(db,actor,{name:'Gamis',category:'Fashion'}),v=createVariant(db,actor,{productId:p.id,color:'Random',size:'Random',cost:8000,price:14000});
  receiveStock(db,actor,{variantId:v.id,quantity:10,reference:'test',requestId:'receive1'});
  const shift=openShift(db,actor,{openingCash:50000}),base={shiftId:shift.id,paid:14000,items:[{variantId:v.id,price:14000,quantity:1}]};
  assert.throws(()=>checkout(db,actor,{...base,requestId:'no-confirm',method:'QRIS',reference:'Q1'}),{status:400});
  assert.throws(()=>checkout(db,actor,{...base,paid:15000,requestId:'overpaid',method:'DEBIT',reference:'D1',confirmed:true}),{status:400});
  assert.throws(()=>checkout(db,actor,{...base,requestId:'invalid',method:'BITCOIN'}),{status:400});
  assert.throws(()=>checkout(db,actor,{...base,requestId:'no-ref',method:'TRANSFER',confirmed:true}),{status:400});
  for(const method of ['CASH','QRIS','TRANSFER','DEBIT','CREDIT']){
   const input={...base,requestId:method,method,paid:method==='CASH'?20000:14000,reference:method+'-ref',confirmed:true};
   const result=checkout(db,actor,input);assert.equal(result.method,method);assert.equal(result.change_due,method==='CASH'?6000:0);
   assert.equal(checkout(db,actor,input).id,result.id);
  }
  assert.throws(()=>checkout(db,actor,{...base,requestId:'duplicate',method:'QRIS',reference:'qris-ref',confirmed:true}),{status:409});
  const status=shiftStatus(db,actor);assert.ok(Number.isFinite(Date.parse(status.server_time)));assert.equal(status.shift.sales,70000);assert.equal(status.shift.expected_cash,64000);assert.deepEqual(status.shift.breakdown,{CASH:14000,QRIS:14000,TRANSFER:14000,DEBIT:14000,CREDIT:14000});
  assert.equal(status.shift.operational_date,db.prepare("SELECT date(?,'+7 hours') AS d").get(shift.opened_at).d);
  assert.equal(db.prepare('SELECT quantity FROM inventory_stock WHERE variant_id=?').get(v.id).quantity,5);
  const close=closeShift(db,actor,{shiftId:shift.id,countedCash:64000});assert.equal(close.difference,0);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM pos_payments').get().n,5);
 }finally{db.close();}
});
test('Migration 013 preserves prior cash receipts and expected shift cash',()=>{
 const temp=mkdtempSync(join(tmpdir(),'cb-payment-migration-')),db=openDb(':memory:');
 try{
  cpSync(migrations,temp,{recursive:true});rmSync(join(temp,'013_pos_payment_methods.sql'));rmSync(join(temp,'014_receipt_barcodes.sql'));rmSync(join(temp,'015_faktur_tracking.sql'));rmSync(join(temp,'016_printer_settings.sql'));rmSync(join(temp,'017_sale_returns.sql'));rmSync(join(temp,'018_pos_holds.sql'));rmSync(join(temp,'019_stock_opname.sql'));rmSync(join(temp,'020_cash_drawer.sql'));rmSync(join(temp,'021_notifications.sql'));rmSync(join(temp,'022_device_management.sql'));rmSync(join(temp,'023_inventory_sync.sql'));migrate(db,temp);
  createBootstrap(db,{username:'dev',fullName:'Dev',password:'test-only-passphrase',role:'SUPERADMIN'});const id=db.prepare("SELECT id FROM users WHERE username='dev'").get().id;
  const at='2026-12-21T18:00:00.000Z',request={shiftId:'old-shift',paid:20000,items:[]};
  db.prepare('INSERT INTO cash_shifts(id,cashier_id,opened_at,opening_cash) VALUES(?,?,?,?)').run('old-shift',id,at,10000);
  db.prepare('INSERT INTO pos_sales VALUES(?,?,?,?,?,?,?,?,?,?)').run('old-sale','OLD','old-request',JSON.stringify(request),id,'old-shift',at,14000,20000,6000);
  migrate(db,migrations);const row=db.prepare('SELECT * FROM pos_payments WHERE sale_id=?').get('old-sale');assert.equal(row.method,'CASH');assert.equal(row.amount,14000);
  const current=shiftStatus(db,{id,permissions:['pos.sell']}).shift;assert.equal(current.expected_cash,24000);assert.equal(current.operational_date,'2026-12-22');assert.equal(current.sales,14000);
  assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 }finally{db.close();rmSync(temp,{recursive:true,force:true});}
});
