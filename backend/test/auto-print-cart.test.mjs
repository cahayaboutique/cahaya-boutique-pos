import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const read=name=>readFileSync(new URL('../../frontend/public/'+name,import.meta.url),'utf8');
class E {
 constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.textContent='';this.value='';this.checked=false;this.disabled=false;this.elements=[];this.classList={toggle(){}};}
 append(...a){for(const c of a){c.parent=this;this.children.push(c);if(c.tag==='link')queueMicrotask(()=>c.onload());}}
 replaceChildren(...a){this.children=[];this.append(...a);}
 addEventListener(k,f){this.listeners[k]=f;}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
 decode(){return Promise.resolve();}
 getBoundingClientRect(){return {height:320};}
 querySelector(){return this.button??=new E('button');}
 focus(){}reset(){}
}
const pause=()=>new Promise(r=>setTimeout(r,20));
test('Cashier cart edits invalidate payment and cancel without checkout; auto opens only after commit',async()=>{
 const ids=new Map(),get=id=>{if(!ids.has(id))ids.set(id,new E(id));return ids.get(id);};
 get('pos-auto-print').checked=true;get('pos-method').value='CASH';get('pos-print-width').value='default';
 const document={getElementById:get,createElement:t=>new E(t),addEventListener(){},hidden:false};
 const shift={id:'shift',transactions:0,opening_cash:0,expected_cash:0,sales:0,opened_at:new Date().toISOString(),breakdown:{}};
 let checkoutCount=0,release,fail=false,opened=0,nav=[],closed=0;
 const window={open(){opened++;return {closed:false,document:{body:{}},location:{replace(s){nav.push(s);}},close(){this.closed=true;closed++;}};}};
 const fetch=async(path,opts)=>{
 if(path.endsWith('/checkout')){checkoutCount++;await new Promise(r=>release=r);if(fail)return {ok:false,status:409,json:async()=>({error:'stock conflict'})};return {ok:true,json:async()=>({id:'sale',receipt_barcode:'CBJ00000001',method:'CASH',change_due:0})};}
 return {ok:true,json:async()=>({shift,server_time:new Date().toISOString()})};};
 runInNewContext(read('pos.js'),{window,document,fetch,Intl,Date,performance,URLSearchParams,crypto:{randomUUID:()=>String(checkoutCount)},sessionStorage:{getItem(){},setItem(){},removeItem(){}},confirm:()=>true,setTimeout,clearTimeout,setInterval:()=>1,clearInterval(){}});
 window.CBPos.show({id:'cash',role_id:'KASIR',permissions:['pos.sell']});await pause();
 const item={id:'v',name:'Gamis',price:100,quantity:8,color:'Hitam',size:'M'};
 window.CBPos.add(item);get('pos-paid').value='100';const row=get('pos-cart').children[0];row.children.at(-1).children[1].listeners.click();assert.equal(get('pos-paid').value,'');
 get('pos-cancel-cart').listeners.click();assert.equal(checkoutCount,0);assert.equal(opened,0);assert.equal(get('pos-pay').disabled,true);
 window.CBPos.add(item);get('pos-paid').value='100';get('pos-pay-form').listeners.submit({preventDefault(){}});assert.equal(checkoutCount,1);assert.equal(opened,1);assert.equal(nav.length,0);assert.equal(get('pos-cancel-cart').disabled,true);release();await pause();assert.match(nav[0],/type=sale&id=sale&width=default&auto=1/);assert.match(get('pos-receipt-status').textContent,/Lunas/);
 fail=true;window.CBPos.add(item);get('pos-paid').value='100';get('pos-pay-form').listeners.submit({preventDefault(){}});release();await pause();assert.equal(nav.length,1);assert.equal(closed,1);assert.equal(get('pos-cancel-cart').disabled,false);
});
test('Automated receipt invokes print once after loaded; duplicate automatic request does not invoke it',async()=>{
 for(const skipped of [false,true]){
 const ids=new Map(),get=id=>{if(!ids.has(id))ids.set(id,new E(id));return ids.get(id);},head=new E('head');
 const document={getElementById:get,head,createElement:t=>new E(t)};
 const receipt={type:'sale',header:{faktur_no:'CBJ00000001',created_at:'2026-12-22T00:00:00Z',actor:'Kasir',total:100,paid:100,change_due:0,method:'CASH'},items:[],print_count:0};
 let requests=0,printed=0;
 const window={CBCode128:{draw(){}},print(){printed++;assert.ok(get('receipt-paper').children.length>5);assert.equal(head.children.length,1);},close(){}};
 const fetch=async(path,opts)=>{if(path==='/api/printer/settings')return {ok:true,json:async()=>({printer_name:'Cahaya Kasir',connection:'USB',paper_width:80,page_profile:'POS80',font_size:11})};if(path.endsWith('/print')){requests++;assert.equal(JSON.parse(opts.body).auto,true);return {ok:true,json:async()=>({...receipt,print_count:1,auto_skipped:skipped})};}return {ok:true,json:async()=>receipt};};
 runInNewContext(read('faktur-print.js'),{window,document,location:{search:'?type=sale&id=sale&auto=1'},URLSearchParams,fetch,setTimeout,clearTimeout,Intl,Date});await pause();assert.equal(requests,1);assert.equal(printed,skipped?0:1);assert.ok(get('receipt-paper').children.length>5);
 }
});
