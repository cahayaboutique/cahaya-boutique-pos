'use strict';
(()=>{
 const $=id=>document.getElementById(id),panel=$('return-panel'),form=$('return-request-form'),rp=n=>Number(n).toLocaleString('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0});
 const statusNames={PENDING:'Menunggu pemeriksaan',INSPECTED:'Menunggu persetujuan',APPROVED:'Disetujui — belum selesai',REJECTED:'Ditolak',CANCELLED:'Dibatalkan',COMPLETED:'Selesai'};
 const methods={CASH:'Tunai',QRIS:'QRIS',TRANSFER:'Transfer',DEBIT:'Debit',CREDIT:'Kartu Kredit'};
 let actor=null,epoch=0,busy=false,sale=null,replacement=null,pendingRequest=null,detailSeq=0,replacementSeq=0;
 const admin=()=>['ADMIN','SUPERADMIN'].includes(actor?.role_id),cash=()=>actor?.role_id==='KASIR',stock=()=>actor?.role_id==='STOKER';
 const msg=s=>$('return-message').textContent=s;
 function el(tag,text){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;}
 async function req(path,data){const r=await fetch('/api/returns/'+path,{credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const out=await r.json();if(!r.ok)throw Object.assign(Error(out.error||'Permintaan gagal.'),{http:r.status});return out;}
 function hide(){actor=null;epoch++;detailSeq++;replacementSeq++;busy=false;sale=null;replacement=null;pendingRequest=null;panel.hidden=true;form.reset();$('return-query').value='';$('return-request-form').hidden=true;$('return-list').replaceChildren();$('return-damaged').replaceChildren();msg('');}
 function show(profile,slot){hide();if(!['KASIR','STOKER','ADMIN','SUPERADMIN'].includes(profile?.role_id))return;actor=profile;$(slot).append(panel);panel.hidden=false;$('return-lookup-form').hidden=stock();$('return-damage-panel').hidden=cash();refresh();}
 function btn(label,fn){const b=el('button',label);b.type='button';b.className='outline-button';b.addEventListener('click',fn);return b;}
 function setBusy(on){busy=on;for(const node of panel.querySelectorAll('button,input,select,textarea'))node.disabled=on;}
 function summary(){const i=sale?.items.find(i=>i.variant_id===$('return-item').value);const q=Number($('return-qty').value);$('return-original-info').textContent=i?'Sisa dapat diretur: '+i.available+' · Harga asli '+rp(i.unit_price):'—';$('return-original-info').textContent+=sale?' · '+sale.faktur_no:'';
 if(i)$('return-qty').max=i.available;
 const replacing=$('return-kind').value==='exchange';$('return-replace-fields').hidden=!replacing;
 const current=replacing&&replacement&&$('return-replacement-code').value.trim()?replacement:null;const net=(current?current.price*Number($('return-replace-qty').value):0)-(i?i.unit_price*q:0);
 $('return-estimate').textContent=(replacing&&!current?'Cari barang pengganti dahulu.':(net<0?'Refund '+rp(-net):net>0?'Tambahan bayar '+rp(net):'Tidak ada selisih'));
 }
 function renderList(data){const nodes=[];for(const r of data.rows){
 const box=el('article');box.className='return-row';const title=el('h3',r.return_no+' · '+statusNames[r.status]);box.append(title,el('p',r.faktur_no+' · '+r.name+' / '+r.color+' / '+r.size+' × '+r.quantity),el('p','Alasan: '+r.reason+(r.condition?' · '+(r.condition==='SELLABLE'?'Layak jual':'Rusak'):'')+' · Pemohon: '+r.requester));
 if(r.replacement_name)box.append(el('p','Pengganti: '+r.replacement_name+' × '+r.replacement_qty));
 if(!stock())box.append(el('p',(r.net<0?'Refund '+rp(-r.net):r.net>0?'Tambahan '+rp(r.net):'Tanpa selisih')+' · '+methods[r.method]));
 if(r.decision_note)box.append(el('p','Catatan: '+r.decision_note));
 const actions=el('div');actions.className='return-actions';
 if((stock()||admin())&&r.status==='PENDING'){for(const [condition,label] of [['SELLABLE','Layak jual'],['DAMAGED','Barang rusak']])actions.append(btn(label,()=>{if(confirm('Konfirmasi hasil pemeriksaan: '+label+'?'))act('inspect',{id:r.id,condition});}));}
 if(admin()&&r.status==='INSPECTED')actions.append(btn('Setujui retur',()=>{const note=prompt('Catatan persetujuan','Disetujui');if(note?.trim())act('decide',{id:r.id,decision:'APPROVE',note});}));
 if(admin()&&['PENDING','INSPECTED','APPROVED'].includes(r.status))actions.append(btn('Tolak',()=>{const note=prompt('Alasan penolakan');if(note?.trim())act('decide',{id:r.id,decision:'REJECT',note});}));
 if((admin()||cash()&&r.requested_by===actor.id)&&['PENDING','INSPECTED','APPROVED'].includes(r.status))actions.append(btn('Batalkan pengajuan',()=>{const note=prompt('Alasan pembatalan');if(note?.trim())act('cancel',{id:r.id,note});}));
 if(cash()&&r.status==='APPROVED')actions.append(btn('Selesaikan retur',()=>{let reference=null;const label=r.net<0?'Refund '+rp(-r.net):r.net>0?'Terima tambahan '+rp(r.net):'Tanpa selisih';if(r.net!==0&&r.method!=='CASH'){reference=prompt('Masukkan referensi transaksi '+methods[r.method]+' yang sudah berhasil (bukan nomor kartu).');if(!reference?.trim())return;}if(confirm(label+' — '+methods[r.method]+'. Pastikan pembayaran/refund dan penyerahan barang benar-benar siap/dilakukan. Catat penyelesaian?'))act('settle',{id:r.id,expectedDifference:r.net,confirmed:true,reference});}));
 if(!stock()&&r.status==='COMPLETED')actions.append(btn('Cetak struk retur',()=>{const tab=window.open('/ui/faktur-print.html?type=return&id='+encodeURIComponent(r.id),'_blank');if(tab)tab.opener=null;else msg('Izinkan pop-up untuk cetak.');}));
 box.append(actions);nodes.push(box);
 }$('return-list').replaceChildren(...(nodes.length?nodes:[el('p','Belum ada pengajuan retur.')]));
 $('return-damaged').replaceChildren(...(data.damaged.length?data.damaged.map(x=>el('li',x.name+' / '+x.color+' / '+x.size+' · '+x.sku+' — '+x.quantity+' unit')):[el('li','Belum ada barang rusak tercatat.')]));
 }
 async function refresh(){if(!actor)return;const tag=epoch;try{const d=await req('list');if(tag===epoch)renderList(d);}catch(e){if(tag===epoch)msg(e.message);}}
 async function act(path,data){if(!actor||busy)return;const tag=epoch;setBusy(true);try{const d=await req(path,data);if(tag!==epoch)return;msg(d.return_no+' · '+statusNames[d.status]);await refresh();if(path==='settle'){window.CBInventory?.reload();window.CBPos?.refresh?.();}}
 catch(e){if(tag===epoch){msg(e.message+' — muat ulang daftar; jangan ulangi pengembalian uang atau pembayaran jika status belum pasti.');await refresh();}}finally{if(tag===epoch)setBusy(false);}}
 $('return-refresh').addEventListener('click',refresh);
 $('return-lookup-form').addEventListener('submit',async e=>{e.preventDefault();if(!actor||busy||pendingRequest)return;const tag=epoch,n=++detailSeq;replacementSeq++;sale=null;replacement=null;form.hidden=true;try{const d=await req('lookup?q='+encodeURIComponent($('return-query').value.trim()));if(tag!==epoch||n!==detailSeq)return;sale=d;form.reset();$('return-replacement-info').textContent='';$('return-item').replaceChildren(...d.items.map(i=>{const o=el('option',i.name+' / '+i.color+' / '+i.size+' — sisa '+i.available);o.value=i.variant_id;o.disabled=i.available<1;return o;}));const first=d.items.find(x=>x.available>0);if(!first){msg('Semua barang sudah diretur atau sedang diajukan.');return;}$('return-item').value=first.variant_id;form.hidden=false;summary();msg('Faktur ditemukan. Pilih satu varian untuk pengajuan.');}catch(e){if(tag===epoch&&n===detailSeq)msg(e.message);}});
 for(const id of ['return-item','return-kind','return-qty','return-replace-qty'])$(id).addEventListener('change',summary);
 $('return-replacement-code').addEventListener('input',()=>{replacementSeq++;replacement=null;$('return-replacement-info').textContent='';summary();});
 $('return-find-replacement').addEventListener('click',async()=>{if(!actor||busy||pendingRequest)return;const tag=epoch,n=++replacementSeq;replacement=null;try{const v=await req('replacement?q='+encodeURIComponent($('return-replacement-code').value.trim()));if(tag!==epoch||n!==replacementSeq)return;replacement=v;$('return-replacement-info').textContent=v.name+' / '+v.color+' / '+v.size+' · '+rp(v.price)+' · stok '+v.quantity;summary();}catch(e){if(tag===epoch&&n===replacementSeq)msg(e.message);}});
 form.addEventListener('submit',async e=>{e.preventDefault();if(!actor||busy||!sale)return;if(!pendingRequest){const exchange=$('return-kind').value==='exchange';if(exchange&&!replacement){msg('Cari barang pengganti terlebih dahulu.');return;}pendingRequest={requestId:crypto.randomUUID(),saleId:sale.id,variantId:$('return-item').value,quantity:Number($('return-qty').value),reason:$('return-reason').value, replacementId:exchange?replacement.id:null,replacementQty:exchange?Number($('return-replace-qty').value):0};}
 const tag=epoch;setBusy(true);try{const d=await req('create',pendingRequest);if(tag!==epoch)return;pendingRequest=null;sale=null;form.hidden=true;msg(d.return_no+' diajukan. Tunggu pemeriksaan dan persetujuan.');await refresh();}
 catch(e){if(tag===epoch){if(e.http>=400&&e.http<500)pendingRequest=null;msg(e.message+(pendingRequest?' — kirim ulang pengajuan yang sama.':''));}}finally{if(tag===epoch){setBusy(false);if(pendingRequest){for(const node of form.querySelectorAll('input,select,textarea'))node.disabled=true;$('return-find-replacement').disabled=true;$('return-submit').textContent='Coba kirim ulang';}else $('return-submit').textContent='Ajukan retur';}}});
 window.CBReturns={show,hide};
})();
