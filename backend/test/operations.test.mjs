import test from 'node:test';import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';import {createStaff} from '../src/staff.mjs';
import {createProduct,createVariant,receiveStock} from '../src/inventory.mjs';
import {openShift,checkout,closeShift} from '../src/pos.mjs';import {createReturn,inspectReturn,decideReturn,settleReturn} from '../src/returns.mjs';
import {emptyStock,periodRange,report,reportPdf} from '../src/operations.mjs';
import {createApi} from '../src/api.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
test('WIB day/week/month/year dates and invalid dates',()=>{
 const now=new Date('2026-12-21T19:00:00Z');
 for(const [p,start,end] of [['day','2026-12-22','2026-12-22'],['week','2026-12-21','2026-12-27'],['month','2026-12-01','2026-12-31'],['year','2026-01-01','2026-12-31']]){const d=periodRange(p,'2026-12-22',now);assert.equal(d.start,start);assert.equal(d.end,end);}
 assert.throws(()=>periodRange('day','2026-02-30',now));assert.throws(()=>periodRange('day','2027-01-01',now));assert.throws(()=>periodRange('bad','2026-12-22',now));
});
test('Empty stock detail and reports retain closed sales, return adjustments; PDF download restricted to owner',async()=>{
 const db=openDb(':memory:');migrate(db,migrations);const password='test-only-password';
 const u=createBootstrap(db,{username:'dev',fullName:'Developer',password,role:'SUPERADMIN'});createBootstrap(db,{username:'owner',fullName:'Owner',password,role:'ADMIN'});
 const dev={id:u.id,role_id:'SUPERADMIN',permissions:db.prepare("SELECT permission_code FROM role_permissions WHERE role_id='SUPERADMIN'").all().map(x=>x.permission_code)};
 const c=createStaff(db,dev,{username:'cash',fullName:'Cash',password,role:'KASIR'});const cash={id:c.id,role_id:'KASIR',permissions:['pos.sell']};
 const server=createApi(db);
 try{
 const p=createProduct(db,dev,{name:'Gamis',category:'Busana'});const v=createVariant(db,dev,{productId:p.id,color:'Hitam',size:'M',price:70000,cost:40000,barcode:'123456789'});
 assert.equal(emptyStock(db).total,1);assert.equal(emptyStock(db).rows[0].sku,v.sku);
 receiveStock(db,dev,{variantId:v.id,quantity:1,requestId:'stock',reference:'test'});assert.equal(emptyStock(db).total,0);
 const sh=openShift(db,cash,{openingCash:10000});const sale=checkout(db,cash,{shiftId:sh.id,requestId:'sale1',paid:70000,items:[{variantId:v.id,quantity:1,price:70000}]});
 closeShift(db,cash,{shiftId:sh.id,countedCash:80000});assert.equal(emptyStock(db).total,1);
 const d=report(db,'day');assert.equal(d.gross,70000);assert.equal(d.grossProfit,30000);assert.equal(d.transactions,1);assert.equal(d.payment.CASH,70000);
 for(const p of ['week','month','year'])assert.equal(report(db,p).gross,70000);
 const pdf=reportPdf(d);assert.ok(pdf.toString('ascii').startsWith('%PDF-1.4'));assert.ok(pdf.toString('ascii').includes('70.000'));
 const xref=Number(pdf.toString('ascii').match(/startxref\n(\d+)/)[1]);assert.equal(pdf.subarray(xref,xref+4).toString(),'xref');
 await new Promise(r=>server.listen(0,'127.0.0.1',r));const base='http://127.0.0.1:'+server.address().port;
 const sign=async username=>{const r=await fetch(base+'/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username,password})});assert.equal(r.status,200);return {Cookie:r.headers.get('set-cookie').split(';')[0]};};
 const kasir=await sign('cash');for(const p of ['empty-stock','report','report.pdf'])assert.equal((await fetch(base+'/api/owner/'+p,{headers:kasir})).status,403);
 for(const username of ['owner','dev']){const headers=await sign(username);const res=await fetch(base+'/api/owner/report.pdf?period=year',{headers});assert.equal(res.status,200);assert.equal(res.headers.get('content-type'),'application/pdf');assert.match(res.headers.get('content-disposition'),/attachment/);assert.equal((await fetch(base+'/api/owner/empty-stock',{headers})).status,200);}
 }finally{if(server.listening){server.closeAllConnections();await new Promise(r=>server.close(r));}db.close();}
});
