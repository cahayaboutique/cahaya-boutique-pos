'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 let active=false,timer=null,page=1,pages=1,seq=0;
 const text=(id,v)=>{$(id).textContent=v;};
 const num=v=>Number(v).toLocaleString('id-ID'),rp=v=>'Rp '+num(v);
 const methods={CASH:'Tunai',QRIS:'QRIS',TRANSFER:'Transfer',DEBIT:'Debit',CREDIT:'Kartu Kredit'};
 const el=(tag,v)=>{const n=document.createElement(tag);if(v!==undefined)n.textContent=v;return n;};
 function row(values){const tr=el('tr');for(const value of values)tr.append(el('td',value));return tr;}
 function empty(tbody,col,msg){const tr=row([msg]);tr.firstChild.colSpan=col;tr.firstChild.className='owner-table-empty';tbody.append(tr);}
 function bars(id,rows,label,amount){
  const host=$(id);host.replaceChildren();
  if(!rows.length){host.append(el('p','Belum ada penjualan.'));return;}
  const max=Math.max(1,...rows.map(amount));
  for(const x of rows){const container=el('div');container.className='owner-bar-row';const head=el('div');head.className='owner-bar-label';head.append(el('span',label(x)),el('strong',rp(amount(x))));const bar=el('progress');bar.max=max;bar.value=amount(x);bar.setAttribute('aria-label',label(x)+' '+rp(amount(x)));container.append(head,bar);host.append(container);}
 }
 function renderSales(d){
  text('owner-sales-total',rp(d.gross));text('owner-sales-sub','Omzet sebelum retur · '+d.day);text('owner-cash-sales',rp(d.payment.CASH));text('owner-gross-profit',rp(d.grossProfit));
  text('owner-sale-count',num(d.transactions));text('owner-item-count',num(d.units));text('owner-sale-average',rp(d.average));text('owner-return-count',num(d.returns.count));text('owner-return-value',rp(d.returns.returnedValue));text('owner-replace-value',rp(d.returns.replacementValue));text('owner-net-sales',rp(d.net));
  text('owner-shift-summary',d.shiftCounts.open+' shift terbuka · '+d.shiftCounts.closed+' shift ditutup');
  bars('owner-sales-chart',d.daily,x=>x.day,x=>x.gross);
  bars('owner-category-chart',d.categories,x=>x.category,x=>x.gross);
  const pay=$('owner-payment-list');pay.replaceChildren();for(const [key,label] of Object.entries(methods)){const div=el('div');div.append(el('dt',label),el('dd',rp(d.payment[key])));pay.append(div);}
  page=d.page;pages=d.pages;text('owner-history-date',d.day+' (WIB) · '+num(d.transactions)+' transaksi tercatat, termasuk shift yang sudah ditutup.');text('owner-page','Halaman '+page+' / '+pages);$('owner-prev').disabled=page<=1;$('owner-next').disabled=page>=pages;
  const sales=$('owner-sales-rows');sales.replaceChildren();for(const x of d.sales){const tr=row([date(x.created_at),x.faktur_no,x.cashier,num(x.units),rp(x.total),methods[x.method]||x.method,x.completedReturns?'Lunas · ada retur':'Lunas',x.closed_at?'Ditutup':'Terbuka']);const td=el('td'),btn=el('button','Detail');btn.type='button';btn.className='staff-action';btn.addEventListener('click',()=>{const panel=$('faktur-panel');if(panel.hidden)return;panel.open=true;$('faktur-query').value=x.faktur_no;$('faktur-form').requestSubmit();panel.scrollIntoView({block:'start'});});td.append(btn);tr.append(td);sales.append(tr);}
  if(!d.sales.length)empty(sales,9,'Belum ada transaksi penjualan pada hari ini.');
  text('owner-shift-counts',d.shiftCounts.open+' terbuka · '+d.shiftCounts.closed+' ditutup · '+d.shiftCounts.total+' shift');
  const shifts=$('owner-shift-rows');shifts.replaceChildren();for(const x of d.shifts){shifts.append(row([x.cashier,date(x.opened_at),x.closed_at?date(x.closed_at):'—',x.closed_at?'Ditutup':'Terbuka',rp(x.opening_cash),num(x.transactions),rp(x.netSales),rp(x.expected_cash),x.counted_cash===null?'—':rp(x.counted_cash),x.counted_cash===null?'—':rp(x.counted_cash-x.expected_cash)]));}
  if(!d.shifts.length)empty(shifts,10,'Belum ada shift pada hari ini.');
 }
 const date=s=>{try{return new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'medium'}).format(new Date(s))+' WIB';}catch{return '—';}};
 async function request(path,opts={}){const r=await fetch(path,{credentials:'same-origin',cache:'no-store',...opts});return {status:r.status,ok:r.ok,data:await r.json()};}
 async function refresh(){
  if(!active||document.hidden)return;
  const n=++seq;
  try{
   const r=await request('/api/owner/status?page='+page);if(!active||n!==seq)return;
   if(r.status===401||r.status===403){location.reload();return;}
   if(!r.ok)throw Error();
   const d=r.data;if(window.CBSync&&$('owner-cloud-pill'))text('owner-cloud-pill',window.CBSync.label(d.cloud));renderSales(d.sales);
   text('owner-online','Online');$('owner-online').className='dev-pill ok';
   text('owner-date',date(d.sampleAt));text('owner-version',d.version);text('owner-stock-units',d.inventory.units.toLocaleString('id-ID'));text('owner-stock-counts',d.inventory.products+' produk · '+d.inventory.variants+' varian');text('owner-stock-alert',d.inventory.empty+' varian stok kosong');
   text('owner-cashiers',d.employees.KASIR.active+' aktif / '+d.employees.KASIR.registered+' terdaftar');
   text('owner-stokers',d.employees.STOKER.active+' aktif / '+d.employees.STOKER.registered+' terdaftar');
   text('owner-cashier-sessions',d.employees.KASIR.activeSessions+' akun');
   text('owner-stoker-sessions',d.employees.STOKER.activeSessions+' akun');
   text('owner-fresh','Pembaruan data penjualan dan akun setiap 10 detik. Sesi aktif bukan indikator kehadiran real-time.');
   $('owner-fresh').classList.remove('dev-error');
  }catch{if(active&&n===seq){text('owner-online','Terputus');$('owner-online').className='dev-pill';text('owner-fresh','Data terakhir mungkin tidak terbaru. Menunggu koneksi.');$('owner-fresh').classList.add('dev-error');}}
 }
 function menu(open){$('owner-sidebar').classList.toggle('open',open);$('owner-dashboard').classList.toggle('nav-expanded',open);$('owner-menu').setAttribute('aria-expanded',String(open));}
 function hide(restore=true){window.CBDevices?.hide();window.CBNotifications?.hide();window.CBDrawer?.hide();window.CBOperations?.hide();window.CBInventory?.hide();window.CBStaff?.hide();active=false;seq++;clearInterval(timer);timer=null;menu(false);$('owner-dashboard').hidden=true;document.body.classList.remove('owner-active');if(restore)document.querySelector('.shell').hidden=false;}
 function show(user){
  if(!['ADMIN','SUPERADMIN'].includes(user.role_id)||!user.permissions?.includes('owner.dashboard.read')){hide(false);return false;}
  hide();active=true;page=1;pages=1;document.querySelector('.shell').hidden=true;$('owner-dashboard').hidden=false;document.body.classList.add('owner-active');
  const name=user.full_name||user.username; text('owner-name',name);text('owner-role-label',user.role_id==='SUPERADMIN'?'Superadmin — akses Owner':'Owner / Pemilik');$('owner-open-dev').hidden=user.role_id!=='SUPERADMIN';text('owner-welcome','Selamat datang, '+name);
  text('owner-avatar',name.trim().split(/\s+/).slice(0,2).map(x=>x.charAt(0).toUpperCase()).join(''));
  if(user.permissions.includes("owner.staff.manage"))window.CBStaff?.show(user,'owner-staff-slot');
  window.CBInventory?.show(user,'owner-inventory-slot');window.CBOperations?.show(user,'owner-ops-slot');window.CBDrawer?.show(user,'owner-drawer-slot');window.CBNotifications?.show(user,'owner-notice-slot','notice-trigger-owner');window.CBDevices?.show(user,'owner-device-slot');refresh();timer=setInterval(refresh,10000);return true;
 }
 $('owner-prev').addEventListener('click',()=>{if(page>1){page--;refresh();}});
 $('owner-next').addEventListener('click',()=>{if(page<pages){page++;refresh();}});
 $('owner-sales-refresh').addEventListener('click',refresh);
 $('owner-menu').addEventListener('click',()=>menu(!$('owner-sidebar').classList.contains('open')));
 $('owner-sidebar-close').addEventListener('click',()=>{menu(false);$('owner-menu').focus();});
 document.addEventListener('keydown',e=>{if(active&&e.key==='Escape')menu(false);});
 $('owner-logout').addEventListener('click',async()=>{const b=$('owner-logout');b.disabled=true;try{const r=await request('/api/auth/logout',{method:'POST'});if(r.ok||r.status===401){hide();location.reload();}else text('owner-fresh','Logout gagal.');}catch{text('owner-fresh','Logout gagal. Server tidak terhubung.');}finally{b.disabled=false;}});
 document.querySelectorAll('#owner-dashboard .dev-nav a').forEach(a=>a.addEventListener('click',()=>{if(matchMedia('(max-width:650px)').matches)menu(false);document.querySelectorAll('#owner-dashboard .dev-nav a').forEach(x=>x.classList.toggle('active',x===a));}));
 window.CBOwner={show,hide};
})();
