import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap,login,session} from '../src/auth.mjs';
import {createProduct,createVariant,catalog} from '../src/inventory.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url));
test('automatic SKU: human-readable, collision-safe, manual accepted and duplicate variant refused',()=>{
 const db=openDb(':memory:');migrate(db,migrations);
 try{
  createBootstrap(db,{username:'dev',fullName:'Dev',password:'test-only-passphrase',role:'SUPERADMIN'});
  const actor=session(db,login(db,'dev','test-only-passphrase').token);
  const p=createProduct(db,actor,{code:'GA001',name:'Test Gamis',category:'Gamis'});
  const common={productId:p.id,cost:25000,price:45000};
  const first=createVariant(db,actor,{...common,color:'Hitam',size:'M',sku:''});
  assert.equal(first.sku,'GA001-HITAM-M');assert.match(first.barcode,/^CB\d{10}$/);
  const second=createVariant(db,actor,{...common,color:'Mocca',size:'L'});
  assert.equal(second.sku,'GA001-MOCCA-L');
  const manual=createVariant(db,actor,{...common,color:'Putih',size:'M',sku:'GA001-MOCCA-XL'});
  assert.equal(manual.sku,'GA001-MOCCA-XL');
  const collision=createVariant(db,actor,{...common,color:'Mocca',size:'XL'});
  assert.equal(collision.sku,'GA001-MOCCA-XL-2');
  assert.throws(()=>createVariant(db,actor,{...common,color:' hitam ',size:'M'}),{status:409});
  assert.throws(()=>createVariant(db,actor,{...common,color:'Biru',size:'XL',sku:manual.sku}),{status:409});
  const got=catalog(db,actor,collision.sku);assert.equal(got.variants[0].id,collision.id);
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM product_variants').get().n,4);
 }finally{db.close();}
});
