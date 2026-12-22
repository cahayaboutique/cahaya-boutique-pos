'use strict';
(()=>{
 const $=id=>document.getElementById(id),rp=n=>new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(n);
 let drawerAttempt=null;
 let held=null,holdAttempt=null,holdsSeq=0,ownReserved=new Map();
 let actor=null,shift=null,cart=new Map(),pending=null,receipt=null,epoch=0,busy=false,scanCount=0,chain=Promise.resolve(),inputTimer=null,keyTimer=null,lastKey=0,fastKeys=0,buffer='';
 const methodNames={CASH:'Tunai',QRIS:'QRIS',TRANSFER:'Transfer',DEBIT:'Debit',CREDIT:'Kartu Kredit'};
 const dayFormat=new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',weekday:'long',day:'numeric',month:'long',year:'numeric'});
 const clockFormat=new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 let clockTimer=null,anchor=null,anchorPerf=0;
 function tick(){if(!actor)return;if(anchor===null){$('pos-date').textContent='Memuat waktu server…';$('pos-clock').textContent='—';return;}
  const d=new Date(anchor+performance.now()-anchorPerf);$('pos-date').textContent=dayFormat.format(d);$('pos-clock').textContent=clockFormat.format(d);
  if(shift){const start=new Date(shift.opened_at),sec=Math.max(0,Math.floor((d-start)/1000));$('pos-open-time').textContent=dayFormat.format(start)+' · '+clockFormat.format(start);$('pos-duration').textContent=Math.floor(sec/3600)+'j '+Math.floor(sec%3600/60)+'m '+sec%60+'d';}
  else{$('pos-open-time').textContent='—';$('pos-duration').textContent='—';}
 }
 const active=()=>Boolean(actor);
 const key=()=> 'cb-pos-pending:'+actor.id;
 function msg(s,error=false){$('pos-message').textContent=s;$('pos-message').classList.toggle('error',error);}
 async function req(path,data){
  const r=await fetch('/api/pos/'+path,{credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});
  const result=await r.json();if(!r.ok)throw Object.assign(Error(result.error||'Permintaan gagal.'),{http:r.status});return result;
 }
 function focus(){if(active()&&!pending&&!busy&&!drawerAttempt&&shift&& !document.hidden)$('pos-scan').focus({preventScroll:true});}
 function resetPayment(){ $('pos-paid').value='';$('pos-reference').value='';$('pos-confirm').checked=false; }
 function total(){return [...cart.values()].reduce((n,x)=>n+x.price*x.count,0);}
 function change(){const p=pending?pending.paid:Number($('pos-paid').value);const amount=pending?pending.items.reduce((n,x)=>n+x.price*x.quantity,0):total();$('pos-change').textContent=rp(Math.max(0,p-amount));}
 function el(tag,text){const x=document.createElement(tag);if(text!==undefined)x.textContent=text;return x;}
 function button(label,fn){const b=el('button',label);b.type='button';b.disabled=!!pending||busy||drawerAttempt;b.addEventListener('click',fn);return b;}
 function render(){
  const locked=!!pending||busy||!!drawerAttempt; $('pos-cancel-cart').disabled=locked||scanCount>0||(!cart.size&&!held);$('pos-hold').disabled=locked||scanCount>0||!shift||!cart.size;$('pos-hold-refresh').disabled=locked||!shift;$('pos-hold-current').textContent=held?'Melanjutkan hold '+held.id.slice(0,8)+' · berlaku hingga '+new Date(held.expires_at).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB':'Keranjang aktif belum mereservasi stok sampai ditahan.'; $('pos-auto-print').disabled=locked;const rows=$('pos-cart');rows.replaceChildren();
  for(const x of cart.values()){
   const tr=el('tr'),name=el('td',x.name);name.append(el('small',x.color+' / '+x.size+' • '+(x.barcode||x.sku)));tr.append(name,el('td',rp(x.price)));
   const count=el('td',String(x.count));tr.append(count,el('td',rp(x.price*x.count)));
   const actions=el('td');actions.append(button('−',()=>{if(x.count>1)x.count--;else cart.delete(x.id);resetPayment();render();focus();}),button('+',()=>{if(x.count>=x.quantity){msg('Stok tidak cukup.',true);return;}x.count++;resetPayment();render();focus();}),button('Hapus',()=>{cart.delete(x.id);resetPayment();render();focus();}));tr.append(actions);rows.append(tr);
  }
  if(!cart.size){const tr=el('tr'),t=el('td','Keranjang kosong. Scan barcode barang.');t.colSpan=5;tr.append(t);rows.append(tr);}
  $('pos-total').textContent=rp(pending?pending.items.reduce((n,x)=>n+x.price*x.quantity,0):total());change();
  $('pos-shift-status').textContent=shift?'Shift aktif • '+shift.transactions+' transaksi':'Shift belum dibuka';
  $('pos-drawer').hidden=(!shift&&!drawerAttempt)||!actor?.permissions?.includes('cash.drawer.record');
  for(const e of $('pos-drawer-form').elements)e.disabled=locked||!shift||scanCount>0;
  $('pos-drawer-retry').hidden=!drawerAttempt;$('pos-drawer-retry').disabled=busy;
  for(const [k,v] of [['in','cash_in'],['out','cash_out'],['deposits','deposits']])$('pos-drawer-'+k).textContent=shift?rp(shift.drawer?.[v]??0):'—';
  $('pos-shift-open').hidden=!!shift;$('pos-shift-close').hidden=!shift;
  for(const e of $('pos-shift-open').elements)e.disabled=locked||scanCount>0;
  for(const e of $('pos-shift-close').elements)e.disabled=locked||scanCount>0||cart.size>0||!!held;
  $('pos-scan').disabled=!shift||locked;$('pos-scan-form').querySelector('button').disabled=!shift||locked;
  const method=pending?.method??$('pos-method').value,cash=method==='CASH';
  $('pos-method').disabled=locked||!shift;$('pos-cash-fields').hidden=!cash;$('pos-noncash-fields').hidden=cash;
  $('pos-paid').required=cash;$('pos-paid').disabled=!cash||locked||!shift;$('pos-exact').disabled=!cash||locked||!shift||!cart.size;
  $('pos-reference').required=!cash;$('pos-reference').disabled=cash||locked||!shift;$('pos-confirm').required=!cash;$('pos-confirm').disabled=cash||locked||!shift;
  $('pos-pay').textContent=cash?'Bayar tunai':'Catat pembayaran '+methodNames[method];
  $('pos-cashier-name').textContent=actor?.full_name||actor?.username||'—';
  $('pos-opening').textContent=shift?rp(shift.opening_cash):'—';$('pos-expected').textContent=shift?rp(shift.expected_cash):'—';
  $('pos-breakdown').hidden=!shift;for(const m of Object.keys(methodNames))$('pos-sum-'+m).textContent=shift?rp(shift.breakdown?.[m]??0):'—';$('pos-sum-total').textContent=shift?rp(shift.sales):'—';tick();
  $('pos-pay').disabled=!shift||locked||scanCount>0||!cart.size;
  $('pos-retry').hidden=!pending;$('pos-retry').disabled=busy;
 }
 async function refresh(){const tag=epoch;const data=await req('shift');if(active()&&tag===epoch){shift=data.shift;anchor=Date.parse(data.server_time);anchorPerf=performance.now();render();}}
 function clearPending(){try{sessionStorage.removeItem(key());}catch{}pending=null;}
 function hide(){if(actor)window.CBDrawer?.hide();drawerAttempt=null;$('pos-drawer-form').reset();$('pos-drawer').open=false;held=null;holdAttempt=null;ownReserved.clear();holdsSeq++;$('pos-hold-rows').replaceChildren();clearInterval(clockTimer);anchor=null;epoch++;actor=null;shift=null;cart.clear();pending=null;receipt=null;busy=false;scanCount=0;chain=Promise.resolve();buffer='';clearTimeout(keyTimer);clearTimeout(inputTimer);$('pos-workspace').hidden=true;$('pos-paid').value='';$('pos-method').value='CASH';$('pos-reference').value='';$('pos-confirm').checked=false;$('pos-scan').value='';$('pos-print').hidden=true;$('pos-print-controls').hidden=true;$('pos-receipt-status').textContent='';$('pos-shift-open').reset();$('pos-shift-close').reset();}
 function show(profile){hide();if(profile?.role_id!=='KASIR'||!profile.permissions.includes('pos.sell'))return;actor=profile;$('pos-workspace').hidden=false;msg('');window.CBDrawer?.show(profile,'pos-drawer-history-slot');try{drawerAttempt=JSON.parse(sessionStorage.getItem(drawerKey())||'null');if(drawerAttempt)$('pos-drawer').open=true;}catch{}
  try{const stored=sessionStorage.getItem(key());if(stored){pending=JSON.parse(stored);msg('Ada pembayaran yang belum dikonfirmasi. Gunakan tombol coba ulang.',true);}}catch{}
  clockTimer=setInterval(tick,1000);render();refresh().then(()=>{focus();loadHolds();}).catch(e=>msg(e.message,true));
 }
 function add(x){if(!active()||!shift||pending||busy||drawerAttempt){msg('Buka shift dan selesaikan pembayaran terlebih dahulu.',true);return;}
  if(Number.isFinite(x.available))x={...x,quantity:x.available+(ownReserved.get(x.id)||0)};
  const old=cart.get(x.id);if((old?.count||0)>=x.quantity){msg('Stok '+x.name+' tidak cukup (tersedia '+x.quantity+').',true);return;}
  if(old&&old.price!==x.price){msg('Harga berubah. Hapus barang dari keranjang dan scan ulang.',true);return;}
  if(!old&&cart.size>=60){msg('Maksimal 60 varian per transaksi.',true);return;}
  cart.set(x.id,{...x,count:(old?.count||0)+1});resetPayment();msg(x.name+' masuk keranjang.');render();focus();
 }
 function scan(code){code=String(code||'').trim();if(!code||!active()||!shift||pending||busy||drawerAttempt)return; if(code.length>64){msg('Barcode terlalu panjang.',true);return;}
  const tag=epoch;scanCount++;render();chain=chain.then(async()=>{if(!active()||tag!==epoch)return;try{const x=await req('scan?barcode='+encodeURIComponent(code)+(held?'&holdId='+encodeURIComponent(held.id):''));if(tag===epoch)add(x);}catch(e){if(tag===epoch)msg(e.message,true);}finally{if(tag===epoch){scanCount--;render();focus();}}});}
 function takeInput(){clearTimeout(inputTimer);const value=$('pos-scan').value;$('pos-scan').value='';fastKeys=0;lastKey=0;scan(value);}
 $('pos-scan-form').addEventListener('submit',e=>{e.preventDefault();takeInput();});
 $('pos-scan').addEventListener('input',e=>{
  const t=performance.now();fastKeys=t-lastKey<120?fastKeys+1:0;lastKey=t;clearTimeout(inputTimer);
  if((fastKeys>=3||e.inputType==='insertFromPaste')&&$('pos-scan').value.length>=4)inputTimer=setTimeout(takeInput,300);
 });
 document.addEventListener('keydown',e=>{
  if(!active()||!shift||pending||busy||drawerAttempt||e.ctrlKey||e.altKey||e.metaKey||e.isComposing||e.repeat)return;
  if(e.target.closest('input,textarea,select,[contenteditable=true]')){buffer='';clearTimeout(keyTimer);return;}
  if(e.key==='Enter'&&buffer.length>=4){e.preventDefault();clearTimeout(keyTimer);const c=buffer;buffer='';scan(c);return;}
  if(e.key.length===1&&/^[A-Za-z0-9._-]$/.test(e.key)){e.preventDefault();buffer=(buffer+e.key).slice(0,65);clearTimeout(keyTimer);keyTimer=setTimeout(()=>{const c=buffer;buffer='';if(c.length>=4)scan(c);},300);}
 });
 $('pos-shift-open').addEventListener('submit',async e=>{e.preventDefault();if(!active()||busy||pending||drawerAttempt)return;const tag=epoch;busy=true;render();try{const openingCash=Number(e.target.elements.opening.value);const result=await req('shift/open',{openingCash});if(tag!==epoch)return;shift=result;await refresh();if(tag!==epoch)return;msg('Shift dibuka. Siap scan barang.');loadHolds();}catch(e){if(tag===epoch)msg(e.message,true);}finally{if(tag===epoch){busy=false;render();focus();}}});
 $('pos-shift-close').addEventListener('submit',async e=>{e.preventDefault();if(!active()||busy||pending||drawerAttempt||cart.size||held||scanCount||!shift)return;const countedCash=Number(e.target.elements.counted.value);if(!confirm('Tutup shift ini?'))return;const tag=epoch;busy=true;render();try{const result=await req('shift/close',{shiftId:shift.id,countedCash});if(tag!==epoch)return;shift=null;loadHolds();window.CBDrawer?.refresh();msg('Shift ditutup. Selisih kas: '+rp(result.difference));e.target.reset();}catch(e){if(tag===epoch)msg(e.message,true);}finally{if(tag===epoch){busy=false;render();}}});
 const drawerKey=()=> 'cb-drawer-pending:'+actor.id;
 function clearDrawer(){drawerAttempt=null;try{sessionStorage.removeItem(drawerKey());}catch{}}
 async function sendDrawer(){
  if(!active()||busy||!drawerAttempt)return;const tag=epoch;busy=true;render();
  try{const r=await fetch('/api/drawer/record',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(drawerAttempt)});const result=await r.json();if(!r.ok)throw Object.assign(Error(result.error||'Gagal mencatat kas'),{http:r.status});if(tag!==epoch)return;clearDrawer();$('pos-drawer-form').reset();window.CBDrawer?.refresh();msg('Mutasi kas berhasil dicatat.');await refresh();}
  catch(e){if(tag===epoch){if(e.http>=400&&e.http<500&&![401,403,408,429].includes(e.http)){clearDrawer();msg(e.message,true);}else msg(e.message+' — coba ulang pencatatan kas dengan ID yang sama.',true);}}
  finally{if(tag===epoch){busy=false;render();}}
 }
 $('pos-drawer-form').addEventListener('submit',e=>{e.preventDefault();if(!active()||!shift||busy||pending||drawerAttempt||scanCount)return;const f=e.target.elements,amount=Number(f.amount.value),reason=f.reason.value.trim();if(!Number.isSafeInteger(amount)||amount<1||amount>1000000000||!reason)return;if(!confirm('Catat '+f.kind.options[f.kind.selectedIndex].text+' '+rp(amount)+'?'))return;drawerAttempt={shiftId:shift.id,requestId:crypto.randomUUID(),kind:f.kind.value,amount,reason};try{sessionStorage.setItem(drawerKey(),JSON.stringify(drawerAttempt));}catch{}sendDrawer();});
 $('pos-drawer-retry').addEventListener('click',sendDrawer);
 $('pos-method').addEventListener('change',()=>{$('pos-reference').value='';$('pos-confirm').checked=false;render();});
 $('pos-paid').addEventListener('input',change);$('pos-exact').addEventListener('click',()=>{$('pos-paid').value=total();change();});
 $('pos-cancel-cart').addEventListener('click',async()=>{
  if(!active()||busy||pending||drawerAttempt||scanCount||(!cart.size&&!held))return;
  if(!confirm('Batalkan keranjang ini? Pembayaran belum dicatat.'))return;
  if(held){const tag=epoch;busy=true;render();try{await req('holds/cancel',{id:held.id});if(tag!==epoch)return;held=null;ownReserved.clear();loadHolds();}catch(e){if(tag===epoch){msg(e.message,true);busy=false;render();}return;}busy=false;}
  holdAttempt=null;cart.clear();resetPayment();$('pos-method').value='CASH';clearTimeout(inputTimer);clearTimeout(keyTimer);buffer='';fastKeys=0;lastKey=0;$('pos-scan').value='';
  msg('Keranjang dibatalkan. Stok dan kas tidak berubah.');render();focus();
 });
 async function loadHolds(){
  const n=++holdsSeq,tag=epoch;const body=$('pos-hold-rows');if(!shift){body.replaceChildren();return;}
  try{const list=await req('holds');if(tag!==epoch||n!==holdsSeq||!active()||!Array.isArray(list))return;body.replaceChildren();
   for(const x of list){const tr=el('tr');for(const v of [x.id.slice(0,8),x.units+' unit / '+x.variants+' varian',rp(x.total),x.expired?'Kedaluwarsa':new Date(x.expires_at).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})])tr.append(el('td',v));const actions=el('td');
    const resume=button('Lanjutkan',()=>resumeSaved(x.id));resume.disabled=!!x.expired||!!held||!!cart.size||busy||!!pending||scanCount>0;
    const cancel=button('Batalkan',()=>cancelSaved(x.id));cancel.disabled=!!pending||busy||drawerAttempt||!!held&&held.id===x.id;actions.append(resume,cancel);tr.append(actions);body.append(tr);
   }if(!list.length){const tr=el('tr'),td=el('td','Belum ada transaksi ditahan.');td.colSpan=5;tr.append(td);body.append(tr);}
  }catch(e){if(tag===epoch&&n===holdsSeq)msg(e.message,true);}
 }
 async function resumeSaved(id){if(!active()||!shift||held||cart.size||busy||pending||drawerAttempt||scanCount){msg('Kosongkan atau tahan keranjang aktif terlebih dahulu.',true);return;}const tag=epoch;busy=true;render();
  try{const h=await req('holds/resume?id='+encodeURIComponent(id));if(tag!==epoch)return;held=h;ownReserved=new Map(h.items.map(x=>[x.id,x.count]));cart=new Map(h.items.map(x=>[x.id,x]));holdAttempt=null;resetPayment();$('pos-method').value='CASH';msg(h.priceChanged?'Harga terbaru berbeda dari saat ditahan. Periksa total baru sebelum pembayaran.':'Transaksi dilanjutkan; reservasi tetap aktif.',h.priceChanged);}catch(e){if(tag===epoch)msg(e.message,true);}finally{if(tag===epoch){busy=false;render();loadHolds();focus();}}
 }
 async function cancelSaved(id){if(!active()||busy||pending||drawerAttempt||held?.id===id||!confirm('Batalkan transaksi tahan dan lepaskan stok?'))return;const tag=epoch;busy=true;render();try{await req('holds/cancel',{id});if(tag===epoch){msg('Reservasi dilepaskan.');window.CBInventory?.reload();}}catch(e){if(tag===epoch)msg(e.message,true);}finally{if(tag===epoch){busy=false;render();loadHolds();}}}
 $('pos-hold-refresh').addEventListener('click',()=>{ $('pos-holds-panel').open=true;loadHolds();});
 $('pos-holds-panel').addEventListener('toggle',()=>{if($('pos-holds-panel').open)loadHolds();});
 $('pos-hold').addEventListener('click',async()=>{
  if(!active()||!shift||busy||pending||drawerAttempt||scanCount||!cart.size)return;if(!confirm('Tahan transaksi selama 30 menit? Belum ada pembayaran dicatat.'))return;
  const data={shiftId:shift.id,previousId:held?.id||null,items:[...cart.values()].map(x=>({variantId:x.id,quantity:x.count,price:x.price}))},serialized=JSON.stringify(data);
  if(!holdAttempt||holdAttempt.serialized!==serialized)holdAttempt={id:crypto.randomUUID(),serialized};const tag=epoch;busy=true;render();
  try{const h=await req('holds/save',{...data,id:holdAttempt.id});if(tag!==epoch)return;if(h.state!=='HELD')throw Error('Hold sudah tidak aktif. Muat daftar hold.');held=null;holdAttempt=null;ownReserved.clear();cart.clear();resetPayment();$('pos-method').value='CASH';$('pos-holds-panel').open=true;msg('Transaksi ditahan. Stok telah direservasi selama 30 menit.');window.CBInventory?.reload();}catch(e){if(tag===epoch)msg(e.message+' Jika koneksi terputus, periksa daftar hold sebelum mencoba lagi.',true);}finally{if(tag===epoch){busy=false;render();loadHolds();focus();}}
 });
 function reservePrint(){
  if(!$('pos-auto-print').checked)return null;
  try{const tab=window.open('about:blank','_blank');if(!tab)return null;tab.opener=null;tab.document.title='Memproses pembayaran';tab.document.body.textContent='Memproses pembayaran. Struk akan dibuka setelah transaksi berhasil.';return tab;}catch{return null;}
 }
 function closeUnused(tab){try{if(tab&&!tab.closed)tab.close();}catch{}}
 function sendPrint(tab,result){
  if(!tab||tab.closed)return false;
  try{const query=new URLSearchParams({type:'sale',id:result.id,width:$('pos-print-width').value,auto:'1'});tab.location.replace('/ui/faktur-print.html?'+query.toString());return true;}catch{closeUnused(tab);return false;}
 }
 async function pay(){
  if(!active()||busy||!pending)return;
  const tag=epoch,auto=$('pos-auto-print').checked,tab=reservePrint();busy=true;render();
  let result;
  try{result=await req('checkout',pending);}
  catch(e){closeUnused(tab);if(tag!==epoch)return;if(e.http>=400&&e.http<500&&![401,403].includes(e.http)){clearPending();msg(e.message,true);}else msg('Status transaksi belum pasti. Jangan bayar lagi; gunakan tombol coba ulang dengan ID yang sama.',true);busy=false;render();focus();return;}
  if(tag!==epoch){closeUnused(tab);return;}
  // Payment is committed; a printer failure must never be treated as a failed checkout.
  receipt=result;clearPending();held=null;holdAttempt=null;ownReserved.clear();cart.clear();loadHolds();resetPayment();$('pos-print').hidden=false;$('pos-print-controls').hidden=false;$('pos-receipt-status').textContent='Lunas • No. Faktur '+result.receipt_barcode+' • '+methodNames[result.method]+' • Kembalian '+rp(result.change_due);
  const opened=auto&&sendPrint(tab,result);if(!opened)closeUnused(tab);
  msg(opened?'Pembayaran berhasil. Struk sedang diproses otomatis.':auto?'Pembayaran berhasil. Jika pop-up diblokir, gunakan Cetak struk terakhir.':'Pembayaran berhasil. Stok telah dikurangi.');
  try{window.CBInventory?.reload();}catch{}try{await refresh();}catch{}
  if(tag===epoch){busy=false;render();focus();}
 }

 $('pos-pay-form').addEventListener('submit',e=>{e.preventDefault();if(!shift||pending||busy||drawerAttempt||scanCount||!cart.size)return;const method=$('pos-method').value,cash=method==='CASH',paid=cash?Number($('pos-paid').value):total();if(!Number.isSafeInteger(paid)||paid<total()){msg('Uang diterima kurang.',true);return;}const reference=cash?null:$('pos-reference').value.trim(),confirmed=!cash&&$('pos-confirm').checked;if(!cash&&(!reference||!confirmed)){msg('Verifikasi pembayaran dan isi referensi transaksi.',true);return;}if(!confirm('Selesaikan pembayaran '+methodNames[method]+' '+rp(total())+'?'))return;
  pending={shiftId:shift.id,requestId:crypto.randomUUID(),...(held?{holdId:held.id}:{}),paid,method,reference,confirmed,items:[...cart.values()].map(x=>({variantId:x.id,quantity:x.count,price:x.price}))};
  try{sessionStorage.setItem(key(),JSON.stringify(pending));}catch{pending=null;msg('Penyimpanan browser gagal; pembayaran dibatalkan sebelum dikirim.',true);return;}pay();
 });
 $('pos-retry').addEventListener('click',pay);


 $('pos-print').addEventListener('click',async()=>{if(!receipt)return;const tag=epoch,button=$('pos-print');button.disabled=true;try{await window.CBFaktur.print('sale',receipt.id,$('pos-print-width').value,true);if(tag===epoch)msg('Permintaan cetak cepat dibuka. Jika dialog Edge masih muncul, aktifkan mode cetak cepat di PC kasir.');}catch(e){if(tag===epoch)msg(e.message,true);}finally{button.disabled=false;}});

 window.CBPos={show,hide,add,refresh:()=>active()?refresh().catch(()=>{}):undefined};
})();
