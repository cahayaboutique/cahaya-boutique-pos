'use strict';
(()=>{
 const $=id=>document.getElementById(id),rp=n=>Number(n).toLocaleString('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}),when=v=>new Date(v).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB';
 const methods={CASH:'Tunai',QRIS:'QRIS',TRANSFER:'Transfer',DEBIT:'Debit',CREDIT:'Kartu Kredit'};
 const kind=t=>t==='sale'?'Penjualan':'Pembelian';
 let active=false,generation=0,selection=null,printing=false;
 function el(tag,value){const e=document.createElement(tag);if(value!==undefined)e.textContent=value;return e;}
 function row(values){const tr=el('tr');for(const v of values)tr.append(el('td',String(v??'—')));return tr;}
 function msg(text,error=false){$('faktur-message').textContent=text;$('faktur-message').classList.toggle('error',error);}
 async function req(path,data){const res=await fetch('/api/faktur/'+path,{credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const result=await res.json();if(!res.ok)throw Error(result.error||'Permintaan gagal.');return result;}
 function render(d){selection=d;const h=d.header;$('faktur-detail').hidden=false;$('faktur-title').textContent='No. Faktur '+kind(d.type)+': '+h.faktur_no;$('faktur-meta').textContent=[when(h.created_at),'Petugas: '+h.actor,d.type==='sale'?'Shift mulai: '+when(h.shift_opened_at)+' · Metode: '+methods[h.method]:'Supplier: '+h.supplier+(h.supplier_note?' · Nota '+h.supplier_note:''),'Total '+rp(h.total)].join(' • ');
  $('faktur-items').replaceChildren(...d.items.map(x=>row([x.name+' / '+x.color+' / '+x.size,x.sku,x.quantity,rp(x.unit_price),rp(x.subtotal)])));
  $('faktur-print-count').textContent='Permintaan cetak: '+d.print_count+' (maksimal 100 riwayat terakhir; bukan konfirmasi cetak fisik).';
  $('faktur-prints').replaceChildren(...d.prints.map(x=>row([when(x.requested_at),x.actor,x.paper_width+' mm'])));
  if(!d.prints.length){const tr=row(['Belum ada permintaan cetak tercatat.']);tr.firstChild.colSpan=3;$('faktur-prints').append(tr);}
 }
 async function lookup(code){if(!active)return;const n=++generation;selection=null;$('faktur-detail').hidden=true;msg('Mencari faktur…');try{const d=await req('lookup?q='+encodeURIComponent(code));if(active&&n===generation){render(d);msg('Faktur ditemukan.');}}catch(e){if(active&&n===generation)msg(e.message,true);}}
 async function recent(){if(!active)return;const n=generation;try{const rows=await req('recent');if(!active||n!==generation)return;$('faktur-recent').replaceChildren();for(const x of rows){const tr=row([x.faktur_no,kind(x.type),when(x.created_at),x.actor,rp(x.total)]);const td=el('td'),b=el('button','Detail');b.type='button';b.className='staff-action';b.addEventListener('click',()=>{$('faktur-query').value=x.faktur_no;lookup(x.faktur_no);});td.append(b);tr.append(td);$('faktur-recent').append(tr);}}catch(e){if(active&&n===generation)msg(e.message,true);}}
 function show(profile){hide();if(!(profile?.permissions?.includes('pos.sell')||profile?.permissions?.includes('purchase.manage')))return;active=true;$('faktur-panel').hidden=false;$('faktur-width').value='default';}
 function hide(){active=false;generation++;selection=null;$('faktur-panel').hidden=true;$('faktur-panel').open=false;$('faktur-detail').hidden=true;$('faktur-query').value='';$('faktur-recent').replaceChildren();$('faktur-items').replaceChildren();$('faktur-prints').replaceChildren();msg('');}
 function print(type,id,width,quick=false){
  if(!active)throw Error('Sesi faktur tidak aktif.');
  const query=new URLSearchParams({type,id,width:String(width)});if(quick&&type==='sale')query.set('quick','1');
  const tab=window.open('/ui/faktur-print.html?'+query.toString(),'_blank');
  if(!tab)throw Error('Izinkan pop-up untuk membuka pratinjau faktur.');
  tab.opener=null;
 }
 $('faktur-form').addEventListener('submit',e=>{e.preventDefault();lookup($('faktur-query').value);});
 $('faktur-panel').addEventListener('toggle',()=>{if($('faktur-panel').open)recent();});
 $('faktur-refresh').addEventListener('click',recent);
 $('faktur-print').addEventListener('click',async()=>{if(!selection||!active)return;const d=selection,n=generation,width=$('faktur-width').value;$('faktur-print').disabled=true;try{print(d.type,d.header.id,width);if(active&&n===generation)msg('Pratinjau faktur dibuka. Klik Cetak struk di halaman baru.');}catch(e){if(active&&n===generation)msg(e.message,true);}finally{$('faktur-print').disabled=false;}});

 window.addEventListener('focus',()=>{if(active&&selection&&$('faktur-panel').open)lookup(selection.header.faktur_no);});
 window.CBFaktur={show,hide,print};
})();
