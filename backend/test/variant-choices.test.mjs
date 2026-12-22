import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createProduct,createVariant} from '../src/inventory.mjs';
class Element {
 constructor(tag){this.tag=tag;this.children=[];this.options=this.children;this.value='';this.listeners={};}
 append(...xs){this.children.push(...xs);}
 setAttribute(){}
 addEventListener(k,fn){this.listeners[k]=fn;}
 focus(){this.focused=true;}
}
test('Dropdowns support Random, required selection, custom legacy values and reset',()=>{
 const window={};runInNewContext(readFileSync(new URL('../../frontend/public/variant-choices.js',import.meta.url),'utf8'),{window,document:{createElement:t=>new Element(t)}});
 const ui=window.CBVariantChoices;
 assert.deepEqual(Array.from(ui.field('color').select.options,o=>o.textContent),['Pilih warna','BIRU','MERAH','KUNING','HITAM','PUTIH','HIJAU','RANDOM','Lainnya — isi manual']);
 const legacyColor=ui.field('color','Mocca');assert.equal(legacyColor.label.children[1].value,'Mocca');
 for(const name of ['color','size']){
  const x=ui.field(name);const [s,i]=x.label.children;
  assert.equal(s.value,'');assert.equal(s.required,true);assert.ok(s.options.some(o=>o.value==='Random'));assert.equal(i.disabled,true);
  s.value='Random';s.listeners.change();assert.equal(i.hidden,true);assert.equal(ui.read(new Map([[name,'Random']]),name),'Random');
  s.value='__cb_custom__';s.listeners.change();assert.equal(i.required,true);assert.equal(i.disabled,false);assert.equal(i.focused,true);assert.equal(ui.read(new Map([[name,s.value],[name+'_custom','  Special  ']]),name),'Special');
  s.value='';x.sync();assert.equal(i.disabled,true);assert.equal(i.value,'');
  const legacy=ui.field(name,'Existing special value');const [ls,li]=legacy.label.children;assert.equal(ls.value,'__cb_custom__');assert.equal(li.value,'Existing special value');assert.equal(li.required,true);
 }
});
test('Random is a literal variant value; duplicate variants remain rejected',()=>{
 const db=openDb(':memory:');
 try{
  migrate(db,fileURLToPath(new URL('../../database/migrations/',import.meta.url)));
  createBootstrap(db,{username:'dev',fullName:'Dev',password:'test-only-passphrase',role:'SUPERADMIN'});
  const id=db.prepare("SELECT id FROM users WHERE username='dev'").get().id;
  const actor={id,role_id:'SUPERADMIN',permissions:['inventory.write','barcode.manage']};
  const p=createProduct(db,actor,{name:'Gamis',category:'Baju'});
  const input={productId:p.id,color:'Random',size:'Random',cost:100,price:150};
  const a=createVariant(db,actor,input);assert.equal(a.color,'Random');assert.equal(a.size,'Random');
  assert.throws(()=>createVariant(db,actor,{...input,color:'random'}),{status:409});
  const b=createVariant(db,actor,{...input,color:'Dusty Rose',size:'37'});assert.equal(b.color,'Dusty Rose');assert.equal(b.size,'37');
 }finally{db.close();}
});
