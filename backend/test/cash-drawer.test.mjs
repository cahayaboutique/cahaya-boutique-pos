import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createStaff} from '../src/staff.mjs';
import {createProduct,createVariant,receiveStock} from '../src/inventory.mjs';
import {openShift,checkout,shiftStatus,closeShift} from '../src/pos.mjs';
import {recordCash,drawerShifts,drawerDetail,drawerPeriod} from '../src/cash-drawer.mjs';
import {ownerSales} from '../src/owner-sales.mjs';
import {report,reportPdf} from '../src/operations.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
test('Cash drawer ledger: permissions, idempotency, noncash exclusion, close reconciliation, history and report',()=>{
 const db=openDb(':memory:');try{
 migrate(db,migrations);const password='test-only-password';
 const actor=(u,role_id)=>({id:u.id,role_id,permissions:db.prepare('SELECT permission_code FROM role_permissions WHERE role_id=?').all(role_id).map(x=>x.permission_code)});
 const dev=actor(createBootstrap(db,{username:'dev',fullName:'Dev',password,role:'SUPERADMIN'}),'SUPERADMIN');
 const make=(username,role)=>actor(createStaff(db,dev,{username,fullName:username,password,role}),role);
 const c=make('cash1','KASIR'),other=make('cash2','KASIR'),st=make('stock1','STOKER');
 const sh=openShift(db,c,{openingCash:50000});openShift(db,other,{openingCash:1000});
 const p=createProduct(db,dev,{name:'Gamis',category:'Fashion'}),v=createVariant(db,dev,{productId:p.id,color:'Hitam',size:'M',cost:10000,price:20000});receiveStock(db,dev,{variantId:v.id,quantity:5,reference:'test',requestId:'stock'});
 const base={shiftId:sh.id,paid:20000,items:[{variantId:v.id,quantity:1,price:20000}]};
 checkout(db,c,{...base,requestId:'cash'});checkout(db,c,{...base,method:'QRIS',confirmed:true,reference:'q1',requestId:'qris'});
 const cash=(requestId,kind,amount)=>({shiftId:sh.id,requestId,kind,amount,reason:'test movement'});
 const x=cash('in','IN',10000);assert.deepEqual(recordCash(db,c,x),recordCash(db,c,x));assert.throws(()=>recordCash(db,c,{...x,amount:999}),{status:409});
 assert.throws(()=>recordCash(db,other,cash('other','IN',100)),{status:409});assert.throws(()=>recordCash(db,st,cash('st','IN',100)),{status:403});
 recordCash(db,c,cash('out','OUT',5000));recordCash(db,c,cash('deposit','DEPOSIT',30000));
 assert.throws(()=>recordCash(db,c,cash('excess','OUT',45001)),{status:409});
 const status=shiftStatus(db,c).shift;assert.equal(status.expected_cash,45000);assert.equal(status.sales,40000);assert.deepEqual({...status.drawer},{cash_in:10000,cash_out:5000,deposits:30000});
 assert.equal(drawerShifts(db,dev).active.expected,46000);assert.equal(drawerShifts(db,c).total,1);assert.throws(()=>drawerDetail(db,other,sh.id),{status:404});assert.throws(()=>drawerShifts(db,st),{status:403});
 assert.equal(ownerSales(db).shifts.find(s=>s.id===sh.id).expected_cash,45000);assert.equal(drawerDetail(db,dev,sh.id).total,3);
 assert.equal(closeShift(db,c,{shiftId:sh.id,countedCash:44000}).difference,-1000);
 assert.equal(recordCash(db,c,x).request_id,'in');assert.throws(()=>recordCash(db,c,cash('closed','IN',100)),{status:409});
 assert.throws(()=>db.exec('DELETE FROM cash_drawer_movements'));assert.throws(()=>db.exec("UPDATE cash_drawer_movements SET amount=1"));
 const now=new Date(),r=report(db,'day',null,now);assert.equal(r.drawer.shortage,1000);assert.equal(r.drawer.deposits,30000);assert.equal(r.net,40000);assert.ok(reportPdf(r).toString().includes('Mutasi kas manual'));assert.equal(drawerPeriod(db,r.range.from,r.range.to).cash_in,10000);
 assert.equal(db.prepare("SELECT count(*) AS n FROM sync_queue WHERE aggregate_type='cash_drawer_movement'").get().n,3);
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');assert.equal(db.prepare('PRAGMA foreign_key_check').all().length,0);
 }finally{db.close();}
});
