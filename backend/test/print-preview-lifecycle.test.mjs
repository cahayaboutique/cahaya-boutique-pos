import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const js=readFileSync(new URL('../../frontend/public/faktur-print.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../../frontend/public/faktur-print.css',import.meta.url),'utf8');
class Element {
 constructor(tag){this.tag=tag;this.children=[];this.listeners={};this.textContent='';this.value='';this.disabled=false;}
 append(...children){for(const c of children){c.parent=this;this.children.push(c);if(c.tag==='link')queueMicrotask(()=>c.onload());}}
 replaceChildren(...children){this.children=[];this.append(...children);}
 addEventListener(key,fn){this.listeners[key]=fn;}
 remove(){if(this.parent)this.parent.children=this.parent.children.filter(c=>c!==this);}
 decode(){return Promise.resolve();}
 getBoundingClientRect(){return {height:380};}
}
const pause=ms=>new Promise(r=>setTimeout(r,ms));
test('Dedicated receipt remains visible and keeps page sizing after window.print returns immediately',async()=>{
 const ids=new Map(['receipt-paper','print-now','paper-width','print-status','close-preview'].map(id=>[id,new Element(id)]));
 const head=new Element('head'),document={head,getElementById:id=>ids.get(id),createElement:tag=>new Element(tag)};
 const receipt={type:'sale',header:{faktur_no:'CBJ00000001',created_at:'2026-12-22T00:00:00Z',actor:'Kasir Uji',total:14000,paid:20000,change_due:6000,method:'CASH'},items:[{name:'DUBAI',size:'Random',color:'Random',quantity:1,unit_price:14000,subtotal:14000}],print_count:0};
 let requests=0,printed=0;const window={CBCode128:{draw:()=>{}},print(){printed++;assert.ok(ids.get('receipt-paper').children.length>5);assert.equal(head.children.length,1);},close(){}};
 const fetch=async(path,options)=>{if(path==='/api/printer/settings')return {ok:true,json:async()=>({printer_name:'Cahaya Kasir',connection:'USB',paper_width:80,page_profile:'POS80',font_size:11})};if(path.endsWith('/print'))requests++;return {ok:true,json:async()=>({...receipt,print_count:requests})};};
 runInNewContext(js,{window,document,location:{search:'?type=sale&id=sale-1&width=58'},URLSearchParams,fetch,setTimeout,clearTimeout,Intl,Date});
 for(let i=0;i<30&&ids.get('print-now').disabled!==false;i++)await pause(5);
 await pause(20);
 assert.equal(requests,0);assert.equal(head.children.length,1);assert.match(head.children[0].href,/w=58&h=/);
 assert.equal(ids.get('print-now').disabled,false);
 await ids.get('print-now').listeners.click();
 assert.equal(requests,1);assert.equal(printed,1);assert.ok(ids.get('receipt-paper').children.length>5);assert.equal(head.children.length,1);
 await ids.get('print-now').listeners.click();assert.equal(requests,2);assert.equal(printed,2);assert.ok(ids.get('receipt-paper').children.length>5);assert.equal(head.children.length,1);
 assert.match(css,/\.print-toolbar\{display:none!important\}/);assert.match(css,/#receipt-paper\{display:block!important;page:cb-receipt/);
});
