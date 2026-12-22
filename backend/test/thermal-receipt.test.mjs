import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {makeUiHandler} from '../src/ui-static.mjs';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createProduct,createVariant,receiveStock} from '../src/inventory.mjs';
import {openShift,checkout} from '../src/pos.mjs';
test('Thermal receipt page sizes restricted to supported rolls and measured heights',()=>{
 const handler=makeUiHandler(fileURLToPath(new URL('../../frontend/public/',import.meta.url)));
 function call(q){let status,body,headers;assert.equal(handler({method:'GET'},{writeHead(s,h){status=s;headers=h;},end(b){body=b;}},new URL('http://127.0.0.1/ui/receipt-page.css?'+q)),true);return {status,body,headers};}
 for(const w of [58,72,80]){const r=call('w='+w+'&h=95');assert.equal(r.status,200);assert.equal(r.body,'@page{size:'+w+'mm 95mm;margin:0}@page cb-receipt{size:'+w+'mm 95mm;margin:0}');}
 for(const q of ['w=210&h=297','w=80&h=0','w=58&h=1300','w=58&h=40%7D'])assert.equal(call(q).status,400);
});
test('Receipt barcode assigned once and sale retry returns the same code',()=>{
 const db=openDb(':memory:');
 try{
  migrate(db,fileURLToPath(new URL('../../database/migrations/',import.meta.url)));
  createBootstrap(db,{username:'dev',fullName:'Dev',password:'test-only-passphrase',role:'SUPERADMIN'});
  const id=db.prepare("SELECT id FROM users WHERE username='dev'").get().id,actor={id,role_id:'SUPERADMIN',permissions:['inventory.write','barcode.manage','pos.sell']};
  const p=createProduct(db,actor,{name:'Celana',category:'Fashion'}),v=createVariant(db,actor,{productId:p.id,color:'Hitam',size:'M',cost:30000,price:51000});
  receiveStock(db,actor,{variantId:v.id,quantity:5,reference:'test',requestId:'receipt-stock'});
  const shift=openShift(db,actor,{openingCash:0});const input={shiftId:shift.id,paid:150000,requestId:'sale-test',items:[{variantId:v.id,quantity:2,price:51000}]};
  const sale=checkout(db,actor,input);assert.match(sale.receipt_barcode,/^CBJ\d{8}$/);assert.equal(checkout(db,actor,input).receipt_barcode,sale.receipt_barcode);
  const next=checkout(db,actor,{...input,requestId:'sale-test2'});assert.notEqual(next.receipt_barcode,sale.receipt_barcode);
 }finally{db.close();}
});
