'use strict';
(()=>{
 const $=id=>document.getElementById(id),fmt=s=>s?new Date(s).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB':'—';
 const label=d=>({disabled:'Cloud nonaktif',sending:'Mengirim',error:'Sinkronisasi tertunda',pending:'Menunggu pengiriman',synced:'ACK diterima',unverified:'Belum terverifikasi'})[d?.state]||'—';
 const errors={network_error:'Koneksi gagal',remote_unavailable:'Cloud belum tersedia',invalid_ack:'ACK tidak valid',event_conflict:'Konflik data',auth_failed:'Autentikasi gagal',invalid_event:'Event ditolak',payload_invalid:'Payload tidak valid',event_invalid:'Event tidak valid',interrupted:'Pengiriman terputus',endpoint_error:'Alamat API salah',too_large:'Data terlalu besar',manual_retry:'Percobaan ulang'};
 const types={product:'Produk',variant:'Varian',supplier:'Supplier',purchase:'Pembelian',purchase_item:'Item pembelian',stock_receipt:'Stok masuk',stock_correction:'Koreksi stok',stock_opname:'Stok opname',stock_opname_item:'Item opname',variant_price_history:'Riwayat harga',inventory_balance:'Saldo stok',cash_shift:'Shift',sale:'Penjualan',sale_return:'Retur',cash_drawer_movement:'Mutasi kas'};
 const states={pending:'Tertunda',sending:'Mengirim',acked:'Terkirim',error:'Gagal'};
 let epoch=0,active=false,page=1,pages=1,timer,busy=false,info=null;
 async function req(path,data){const r=await fetch('/api/cloud/'+path,{cache:'no-store',credentials:'same-origin',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const j=await r.json();if(!r.ok)throw Error(j.error||'Cloud tidak tersedia');return j;}
 function td(tr,s){const e=document.createElement('td');e.textContent=s;tr.append(e);}
 function message(s){$('sync-message').textContent=s;}
 function draw(d){info=d;page=d.page;pages=d.pages;const c=d.counts;
  $('sync-state').textContent=label(d);$('sync-last').textContent=fmt(d.lastAck);$('sync-pending').textContent=c.pending;$('sync-acked').textContent=c.acked;$('sync-error').textContent=c.error;$('sync-sending').textContent=c.sending;$('sync-next-at').textContent=d.blocked?'Butuh pemeriksaan':fmt(d.nextAttempt);$('sync-reason').textContent=d.reason||'Kirim satu arah dari database lokal';$('sync-page').textContent='Halaman '+page+'/'+pages+' · '+d.total+' event';
  $('sync-inventory-count').textContent='Event inventory: '+(d.inventory||[]).map(x=>(states[x.status]||x.status)+' '+x.n).join(' · ');$('sync-retry').disabled=!d.enabled||d.running||busy;$('sync-prev').disabled=page<=1;$('sync-next').disabled=page>=pages;
  const rows=d.rows.map(x=>{const tr=document.createElement('tr');for(const v of [x.event_id.slice(0,8),(types[x.aggregate_type]||x.aggregate_type)+' / '+(x.operation==='snapshot'?'Snapshot':x.operation),fmt(x.created_at),states[x.status]||x.status,x.attempt_count,fmt(x.acked_at),errors[x.last_error]||'—'])td(tr,v);return tr;});if(!rows.length){const tr=document.createElement('tr');td(tr,'Belum ada event.');tr.firstChild.colSpan=7;rows.push(tr);}$('sync-rows').replaceChildren(...rows);
 }
 async function load(){if(!active||busy)return;const n=epoch;try{const d=await req('list?page='+page);if(active&&n===epoch)draw(d);}catch(e){if(active&&n===epoch)message(e.message);}}
 async function retry(){if(!active||busy||!info?.enabled)return;const n=epoch;busy=true;$('sync-retry').disabled=true;try{await req('retry',{});if(active&&n===epoch)message('Percobaan ulang dijadwalkan. Lihat status dan ACK untuk hasil.');}catch(e){if(active&&n===epoch)message(e.message);}finally{if(n===epoch){busy=false;load();}}}
 function hide(){active=false;epoch++;busy=false;clearInterval(timer);}
 function show(){hide();active=true;page=1;message('');load();timer=setInterval(()=>{if(!document.hidden)load();},10000);}
 $('sync-refresh').addEventListener('click',load);$('sync-retry').addEventListener('click',retry);$('sync-prev').addEventListener('click',()=>{if(page>1){page--;load();}});$('sync-next').addEventListener('click',()=>{if(page<pages){page++;load();}});
 window.CBSync={show,hide,label};
})();
