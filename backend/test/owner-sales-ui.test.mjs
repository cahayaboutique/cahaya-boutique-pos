import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=name=>readFileSync(new URL('../../frontend/public/'+name,import.meta.url),'utf8');
class E{
 constructor(){this.children=[];this.textContent='';this.listeners={};this.hidden=false;this.classList={toggle(){},add(){},remove(){},contains(){return false;}};}
 append(...nodes){this.children.push(...nodes);}
 replaceChildren(...nodes){this.children=nodes;}
 get firstChild(){return this.children[0];}
 addEventListener(k,f){this.listeners[k]=f;}
 setAttribute(){}scrollIntoView(){}requestSubmit(){this.submitted=true;}
}
test('Owner UI renders history for closed shift and links a receipt to faktur lookup; paging refreshes data',async()=>{
 const html=read('index.html'),ids=new Map();
 for(const m of html.matchAll(/\bid="([^"]+)"/g)){assert.ok(!ids.has(m[1]),'Duplicate element id '+m[1]);ids.set(m[1],new E());}
 const get=id=>{assert.ok(ids.has(id),'Missing HTML id: '+id);return ids.get(id);};
 const document={getElementById:get,createElement:()=>new E(),querySelector:()=>new E(),querySelectorAll:()=>[],body:new E(),addEventListener(){},hidden:false};
 const now='2026-12-21T18:00:00.000Z',item={id:'s',created_at:now,faktur_no:'CBJ00000001',cashier:'Kasir Uji',total:70000,method:'CASH',closed_at:now,units:1,completedReturns:0};
 const sales={day:'2026-12-22',transactions:51,gross:70000,grossProfit:30000,units:1,average:70000,returns:{count:0,returnedValue:0,replacementValue:0},net:70000,payment:{CASH:70000,QRIS:0,TRANSFER:0,DEBIT:0,CREDIT:0},daily:[{day:'2026-12-22',gross:70000}],categories:[{category:'Busana',gross:70000}],sales:[item],page:1,pages:2,shiftCounts:{open:0,closed:1,total:1},shifts:[{cashier:'Kasir Uji',opened_at:now,closed_at:now,opening_cash:50000,counted_cash:120000,expected_cash:120000,netSales:70000,transactions:1}]};
 const window={};let paths=[];
 const fetch=async path=>{paths.push(path);return {ok:true,status:200,json:async()=>({sales:{...sales,page:Number(path.split('=')[1])},sampleAt:now,version:'0.9.9-dev',inventory:{units:0,products:1,variants:1,empty:1},employees:{KASIR:{active:1,registered:1,activeSessions:0},STOKER:{active:0,registered:0,activeSessions:0}}})};};
 runInNewContext(read('owner.js'),{window,document,fetch,Intl,Date,setInterval:()=>1,clearInterval(){}});
 assert.equal(window.CBOwner.show({role_id:'ADMIN',permissions:['owner.dashboard.read'],username:'owner'}),true);
 await new Promise(r=>setImmediate(r));
 assert.equal(get('owner-online').textContent,'Online');
 assert.equal(get('owner-sales-total').textContent,'Rp 70.000');
 assert.equal(get('owner-sales-rows').children[0].children[7].textContent,'Ditutup');
 assert.equal(get('owner-shift-rows').children[0].children[8].textContent,'Rp 120.000');
 get('owner-sales-rows').children[0].children[8].children[0].listeners.click();
 assert.equal(get('faktur-query').value,'CBJ00000001');assert.equal(get('faktur-form').submitted,true);
 get('owner-next').listeners.click();await new Promise(r=>setImmediate(r));
 assert.equal(paths.at(-1),'/api/owner/status?page=2');assert.equal(get('owner-page').textContent,'Halaman 2 / 2');assert.equal(get('owner-next').disabled,true);
});
