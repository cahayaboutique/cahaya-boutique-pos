import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap,login,session} from '../src/auth.mjs';
import {createProduct,createVariant,catalog} from '../src/inventory.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
test('automatic product code: sequential, manual preserved, same product not duplicated, SKU and barcode independent',()=>{
 const db=openDb(':memory:');migrate(db,migrations);
 try{
  createBootstrap(db,{username:'dev',fullName:'Dev',password:'test-only-passphrase',role:'SUPERADMIN'});
  const actor=session(db,login(db,'dev','test-only-passphrase').token);
  const manual=createProduct(db,actor,{code:'GA001',name:'Manual',category:'Gamis'});assert.equal(manual.code,'GA001');
  const a=createProduct(db,actor,{name:'Test A',category:'Gamis'});assert.equal(a.code,'PRD000001');
  const b=createProduct(db,actor,{code:'   ',name:'Test B',category:'Hijab'});assert.equal(b.code,'PRD000002');
  assert.throws(()=>createProduct(db,actor,{name:' test b ',category:'Hijab'}),{status:409});
  assert.throws(()=>createProduct(db,actor,{code:'PRD000001',name:'Test Dup',category:'Hijab'}),{status:409});
  const c=createProduct(db,actor,{code:'PRD000009',name:'Custom',category:'Hijab'});assert.equal(c.code,'PRD000009');
  const d=createProduct(db,actor,{code:'',name:'Test D',category:'Hijab'});assert.equal(d.code,'PRD000010');
  const v=createVariant(db,actor,{productId:d.id,color:'Hitam',size:'M',cost:10000,price:20000});
  assert.equal(v.sku,'PRD000010-HITAM-M');assert.match(v.barcode,/^CB\d{10}$/);
  assert.equal(catalog(db,actor,d.code).products[0].id,d.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM products').get().n,5);
 }finally{db.close();}
});
