import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createStaff} from '../src/staff.mjs';
import {createProduct,createVariant,receiveStock} from '../src/inventory.mjs';
import {openShift,checkout,closeShift} from '../src/pos.mjs';
import {createReturn,inspectReturn,decideReturn,settleReturn} from '../src/returns.mjs';
import {ownerSales} from '../src/owner-sales.mjs';
import {ownerStatus} from '../src/owner-status.mjs';
import {createApi} from '../src/api.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
test('Owner reporting uses committed sales and closed shifts, WIB boundary, return settlements, payment totals, pagination and role isolation',async()=>{
 const db=openDb(':memory:');migrate(db,migrations);
 const password='test-only-passphrase';
 const u=createBootstrap(db,{username:'dev',fullName:'Developer',password,role:'SUPERADMIN'});
 const permissions=role=>db.prepare('SELECT permission_code FROM role_permissions WHERE role_id=?').all(role).map(x=>x.permission_code);
 const dev={id:u.id,role_id:'SUPERADMIN',permissions:permissions('SUPERADMIN')};
 const staff=createStaff(db,dev,{username:'cash1',fullName:'Kasir Test',password,role:'KASIR'});
 const cash={id:staff.id,role_id:'KASIR',permissions:permissions('KASIR')};
 const st=createStaff(db,dev,{username:'stok1',fullName:'Stoker Test',password,role:'STOKER'});
 createBootstrap(db,{username:'owner',fullName:'Owner',password,role:'ADMIN'});
 const server=createApi(db);
 try{
 const p=createProduct(db,dev,{name:'Gamis',category:'Busana'});
 const v=createVariant(db,dev,{productId:p.id,color:'Hitam',size:'M',cost:10000,price:14000,barcode:'8996987420042'});
 receiveStock(db,dev,{variantId:v.id,quantity:60,requestId:'stock',reference:'simulasi'});
 const shift=openShift(db,cash,{openingCash:10000});
 const sale=checkout(db,cash,{shiftId:shift.id,requestId:'sale1',paid:20000,items:[{variantId:v.id,quantity:1,price:14000}]});
 const qris=checkout(db,cash,{shiftId:shift.id,requestId:'sale2',paid:14000,method:'QRIS',reference:'test-qris',confirmed:true,items:[{variantId:v.id,quantity:1,price:14000}]});
 const when=new Date(sale.created_at);
 let report=ownerSales(db,when);
 assert.equal(report.gross,28000);assert.equal(report.units,2);assert.equal(report.grossProfit,8000);assert.equal(report.payment.CASH,14000);assert.equal(report.payment.QRIS,14000);
 assert.equal(report.sales[0].cashier,'Kasir Test');assert.equal(report.categories[0].category,'Busana');
 const ret=createReturn(db,cash,{saleId:sale.id,variantId:v.id,quantity:1,reason:'Rusak',requestId:'ret1'});
 inspectReturn(db,dev,{id:ret.id,condition:'DAMAGED'});decideReturn(db,dev,{id:ret.id,decision:'APPROVE',note:'OK'});
 settleReturn(db,cash,{id:ret.id,confirmed:true,expectedDifference:-14000});
 closeShift(db,cash,{shiftId:shift.id,countedCash:9500});
 report=ownerSales(db,when);
 assert.equal(report.transactions,2);assert.equal(report.gross,28000);assert.equal(report.net,14000);assert.equal(report.returns.count,1);assert.equal(report.payment.CASH,0);
 assert.equal(report.shiftCounts.closed,1);assert.equal(report.shiftCounts.open,0);assert.equal(report.shifts[0].expected_cash,10000);assert.equal(report.shifts[0].counted_cash,9500);assert.equal(report.shifts[0].netSales,14000);
 assert.equal(report.sales.find(x=>x.id===sale.id).completedReturns,1);assert.ok(report.sales.every(x=>x.closed_at));
 // Day boundary is calculated in WIB, independently from host timezone.
 const next=new Date(Date.parse(report.day+'T17:00:00Z'));
 const prior=ownerSales(db,new Date(next.getTime()-1));assert.equal(prior.day,report.day);assert.equal(prior.gross,28000);
 const after=ownerSales(db,next);assert.equal(after.gross,0);assert.equal(after.daily.at(-2).gross,28000);assert.equal(after.daily.at(-2).adjustment,-14000);
 const sh2=openShift(db,cash,{openingCash:0});
 for(let i=0;i<50;i++)checkout(db,cash,{shiftId:sh2.id,requestId:'page-'+i,paid:14000,items:[{variantId:v.id,quantity:1,price:14000}]});
 report=ownerSales(db,when,2);assert.equal(report.transactions,52);assert.equal(report.pages,2);assert.equal(report.sales.length,2);
 assert.equal(ownerSales(db,when,999).page,2);assert.equal(ownerSales(db,when,0).page,1);
 // API permission, actual report and page parameter.
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const sign=async username=>{const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});assert.equal(r.status,200);return {Cookie:r.headers.get('set-cookie').split(';')[0]};};
 for(const username of ['cash1','stok1'])assert.equal((await fetch(base+'/api/owner/status',{headers:await sign(username)})).status,403);
 for(const username of ['owner','dev']){const r=await fetch(base+'/api/owner/status?page=2',{headers:await sign(username)});assert.equal(r.status,200);const d=await r.json();assert.equal(d.modules.sales,true);assert.equal(d.modules.shifts,true);assert.equal(d.sales.transactions,52);assert.equal(d.sales.page,2);assert.equal(d.sales.sales.length,2);}
 assert.equal(db.prepare('SELECT count(*) AS n FROM pos_sales').get().n,52);
 assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check,'ok');
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}db.close();}
});
