import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync,cpSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {openDb,migrate} from '../src/database.mjs';
import {createBootstrap} from '../src/auth.mjs';
import {createStaff} from '../src/staff.mjs';
import {createProduct,createVariant,receiveStock} from '../src/inventory.mjs';
import {editVariant,correctStock,setArchive} from '../src/inventory-admin.mjs';
import {createSupplier,createPurchase} from '../src/purchases.mjs';
import {openShift,checkout} from '../src/pos.mjs';
import {createReturn,inspectReturn,decideReturn,settleReturn} from '../src/returns.mjs';
import {searchOpname,submitOpname,decideOpname} from '../src/opname.mjs';
import {assignBarcode} from '../src/barcode.mjs';
import {envelope} from '../../cloud/sync/protocol.mjs';
import {handle} from '../../cloud/sync/worker.mjs';
import {syncService} from '../src/cloud-sync.mjs';
import {backupService} from '../src/backup.mjs';
import {restoreDatabase,restoreConfirmation} from '../src/restore-core.mjs';
const migrations=fileURLToPath(new URL('../../database/migrations/',import.meta.url)),password='test-only-password',source='cb-inventory-test',token='ab'.repeat(32),url='https://example.workers.dev/v1/events';
const actor=db=>{const u=createBootstrap(db,{username:'dev',fullName:'Dev',password,role:'SUPERADMIN'});return {id:u.id,role_id:'SUPERADMIN',permissions:db.prepare('SELECT code FROM permissions').all().map(x=>x.code)};};
function data(db,a){const p=createProduct(db,a,{name:'Gamis',category:'Fashion'}),v=createVariant(db,a,{productId:p.id,color:'Biru',size:'M',cost:1000,price:2000});receiveStock(db,a,{variantId:v.id,quantity:3,reference:'PRIVATE-RECEIPT',requestId:'r1'});const s=createSupplier(db,a,{name:'Supplier A',phone:'PRIVATE-PHONE',address:'PRIVATE-ADDRESS'});const purchase=createPurchase(db,a,{supplierId:s.id,invoice:'PRIVATE-INVOICE',note:'PRIVATE-NOTE',requestId:'p1',items:[{variantId:v.id,quantity:2,unitCost:1100}]});editVariant(db,a,{id:v.id,color:'Biru',size:'M',cost:1200,price:2500,reason:'PRIVATE-PRICE'});return {p,v,s,purchase};}
const latest=(db,type,id)=>JSON.parse(db.prepare('SELECT payload_json FROM sync_queue WHERE aggregate_type=? AND aggregate_id=? ORDER BY version DESC LIMIT 1').get(type,id).payload_json);
test('Upgrade from 022 preserves existing POS event bytes, backfills full master and stock, and is idempotent',()=>{
 const db=openDb(':memory:');try{migrate(db,migrations,{through:'022'});const a=actor(db),{p,v,s,purchase}=data(db,a);const shift=openShift(db,a,{openingCash:0});checkout(db,a,{shiftId:shift.id,requestId:'sale1',paid:2500,items:[{variantId:v.id,quantity:1,price:2500}]});
 const old=db.prepare('SELECT * FROM sync_queue ORDER BY rowid').all();assert.equal(old.length,2);assert.deepEqual(migrate(db,migrations),['023_inventory_sync.sql']);assert.deepEqual(db.prepare('SELECT * FROM sync_queue ORDER BY rowid LIMIT 2').all(),old);assert.deepEqual(migrate(db,migrations),[]);
 assert.equal(latest(db,'variant',v.id).price,2500);assert.equal(latest(db,'product',p.id).name,'Gamis');assert.equal(latest(db,'supplier',s.id).name,'Supplier A');assert.equal(latest(db,'purchase',purchase.id).total,2200);assert.equal(latest(db,'inventory_balance',v.id).quantity,4);
 assert.equal(db.prepare("SELECT count(*) n FROM sync_queue WHERE aggregate_type='variant_price_history'").get().n,1);assert.equal(db.prepare("SELECT count(*) n FROM sync_queue WHERE aggregate_type='purchase_item'").get().n,1);assert.equal(db.prepare("SELECT count(*) n FROM sync_queue WHERE aggregate_type='stock_receipt'").get().n,2);
 for(const e of db.prepare('SELECT * FROM sync_queue').all())assert.ok(envelope(e,source));
 }finally{db.close();}
});
test('Inventory capture is atomic, tracks prices, barcode, purchases, opname, archive and exact physical stock after sale and return',async()=>{
 const db=openDb(':memory:'),cloud=openDb(':memory:');try{migrate(db,migrations);const a=actor(db),{p,v,s,purchase}=data(db,a);assert.equal(latest(db,'inventory_balance',v.id).quantity,5);
 const n=()=>db.prepare('SELECT count(*) n FROM sync_queue').get().n;let before=n();
 assert.throws(()=>createPurchase(db,a,{supplierId:s.id,invoice:'bad',requestId:'bad',items:[{variantId:v.id,quantity:1,unitCost:1},{variantId:'missing',quantity:1,unitCost:1}]}));assert.equal(n(),before);assert.equal(latest(db,'inventory_balance',v.id).quantity,5);
 const bar=assignBarcode(db,a,{variantId:v.id});assert.ok(bar.barcode);assert.equal(latest(db,'variant',v.id).barcode,bar.barcode);
 const cash=createStaff(db,a,{username:'cash',fullName:'Cashier',password,role:'KASIR'}),c={id:cash.id,role_id:'KASIR',permissions:db.prepare("SELECT permission_code FROM role_permissions WHERE role_id='KASIR'").all().map(x=>x.permission_code)};const shift=openShift(db,c,{openingCash:10000});const sold=checkout(db,c,{shiftId:shift.id,requestId:'sale1',paid:2500,items:[{variantId:v.id,quantity:1,price:2500}]});assert.equal(latest(db,'inventory_balance',v.id).quantity,4);
 const ret=createReturn(db,a,{saleId:sold.id,variantId:v.id,quantity:1,reason:'PRIVATE-RETURN',requestId:'return1'});inspectReturn(db,a,{id:ret.id,condition:'SELLABLE'});decideReturn(db,a,{id:ret.id,decision:'APPROVE',note:'PRIVATE-APPROVE'});settleReturn(db,c,{id:ret.id,confirmed:true,expectedDifference:-2500});assert.equal(latest(db,'inventory_balance',v.id).quantity,5);
 const snap=searchOpname(db,a,v.sku)[0];submitOpname(db,a,{id:'opname-1',note:'PRIVATE-COUNT',items:[{variantId:v.id,counted:4,snapshot:snap.snapshot}]});decideOpname(db,a,{id:'opname-1',action:'APPROVED',note:'PRIVATE-DECISION'});assert.equal(latest(db,'inventory_balance',v.id).quantity,4);assert.equal(latest(db,'stock_opname','opname-1').state,'APPROVED');assert.equal(latest(db,'stock_opname_item','opname-1:'+v.id).counted,4);
 correctStock(db,a,{id:v.id,expected:4,target:0,reason:'PRIVATE-CORRECTION',requestId:'cor1'});setArchive(db,a,{id:v.id,kind:'variant',archived:true,reason:'PRIVATE-ARCHIVE'});assert.equal(latest(db,'variant',v.id).archived,1);setArchive(db,a,{id:v.id,kind:'variant',archived:false,reason:'PRIVATE-RESTORE'});assert.equal(latest(db,'variant',v.id).archived,0);setArchive(db,a,{id:p.id,kind:'product',archived:true,reason:'p'});assert.equal(latest(db,'product',p.id).archived,1);
 assert.equal(latest(db,'inventory_balance',v.id).quantity,db.prepare('SELECT quantity FROM inventory_stock WHERE variant_id=?').get(v.id).quantity);
 cloud.exec(readFileSync(new URL('../../cloud/sync/schema.sql',import.meta.url),'utf8'));const DB={prepare(sql){return {bind(...args){return {async run(){return cloud.prepare(sql).run(...args);},async first(){return cloud.prepare(sql).get(...args)??null;}};}};}};
 const sync=syncService(db,{config:{enabled:true,url,source,token},fetcher:(url,opts)=>handle(new Request(url,opts),{CB_SOURCE:source,CB_SYNC_TOKEN:token,DB})});
 for(let i=0;i<20&&sync.stats().counts.pending;i++)await sync.tick();assert.equal(sync.stats().counts.error,0);assert.equal(sync.stats().counts.acked,n());assert.equal(cloud.prepare('SELECT count(*) n FROM replicated_events').get().n,n());assert.ok(!JSON.stringify(cloud.prepare('SELECT event_json FROM replicated_events').all()).includes('PRIVATE'));
 const version=db.prepare("SELECT version FROM sync_queue WHERE aggregate_type='inventory_balance' AND aggregate_id=? ORDER BY version").all(v.id).map(x=>x.version);assert.deepEqual(version,Array.from({length:version.length},(_,i)=>i+1));await sync.stop();
 }finally{db.close();cloud.close();}
});
test('Verified 022 backup remains restorable into 023 staged schema without losing its data',()=>{
 const root=mkdtempSync(join(tmpdir(),'cb-sync-backup-')),legacyDir=join(root,'migrations'),dir=join(root,'backups'),target=join(root,'cahaya-dev.sqlite');let db;try{
 cpSync(migrations,legacyDir,{recursive:true});rmSync(join(legacyDir,'023_inventory_sync.sql'));db=openDb(target);migrate(db,legacyDir);const a=actor(db),{v}=data(db,a);const old=backupService(db,{dir,migrations:legacyDir}).create('manual',a);assert.equal(old.schemaVersion,'022');migrate(db,migrations);
 const newer=backupService(db,{dir,migrations});assert.equal(newer.verify(old.id).m.schemaVersion,'022');assert.equal(newer.create('manual',a).schemaVersion,'023');db.close();db=null;
 restoreDatabase({target,dir,migrations,id:old.id,username:'dev',password,confirm:restoreConfirmation});db=openDb(target);assert.equal(latest(db,'inventory_balance',v.id).quantity,5);assert.equal(db.prepare('SELECT enforce FROM device_policy').get().enforce,0);assert.ok(db.prepare("SELECT 1 FROM schema_migrations WHERE name='023_inventory_sync.sql'").get());
 }finally{db?.close();rmSync(root,{recursive:true,force:true});}
});
