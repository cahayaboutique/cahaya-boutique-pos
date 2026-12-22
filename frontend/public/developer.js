'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 let timer=null,active=false,points=[];
 const fmtBytes=n=>Number.isFinite(n)?(n/1073741824).toFixed(1)+' GiB':'Tidak tersedia';
 const pct=n=>Number.isFinite(n)?n+'%':'—';
 const dur=n=>Number.isFinite(n)?Math.floor(n/86400)+'h '+Math.floor(n%86400/3600)+'j '+Math.floor(n%3600/60)+'m':'—';
 const localDate=s=>{try{return new Intl.DateTimeFormat('id-ID',{timeZone:'Asia/Jakarta',dateStyle:'medium',timeStyle:'medium'}).format(new Date(s))+' WIB';}catch{return '—';}};
 const actions={'session.login':'Login','session.logout':'Logout','bootstrap.created':'Pembuatan akun'};
 function text(id,value){$(id).textContent=value;}
 function row(values){const tr=document.createElement('tr');for(const value of values){const td=document.createElement('td');td.textContent=value;tr.append(td);}return tr;}
 function chart(){
  const coord=(key)=>points.map((p,i)=>Number.isFinite(p[key])?[(points.length===1?30:30+i*280/Math.max(points.length-1,1)),110-p[key]]:null);
  for(const key of ['cpu','ram']){
    const chunks=[];let line=[];for(const p of coord(key)){if(p)line.push(p);else if(line.length){chunks.push(line);line=[];}}if(line.length)chunks.push(line);
    const path=chunks.map(a=>a.map((p,i)=>(i?'L':'M')+p.join(' ')).join(' ')).join(' ');
    $('dev-'+key+'-path').setAttribute('d',path);
  }
  text('chart-start',points.length?new Date(points[0].t).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'}):'—');
  text('chart-end',points.length?new Date(points.at(-1).t).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'})+' WIB':'—');
 }
 async function request(path,opts={}){const r=await fetch(path,{credentials:'same-origin',cache:'no-store',...opts});return {status:r.status,ok:r.ok,data:await r.json()};}
 async function update(){
  if(!active||document.hidden)return;
  try{
   const r=await request('/api/developer/status');if(!active)return;
   if(r.status===401||r.status===403){location.reload();return;}
   if(!r.ok)throw Error();
   const d=r.data;text('dev-stock-count',d.inventory.empty+' varian stok habis');
   text('dev-api-state','Online');$('dev-api-state').className='dev-pill ok';text('dev-server','Online');$('dev-server').className='ok';
   text('dev-db',d.database.reachable?'Terhubung':'Tidak terhubung');$('dev-db').className=d.database.reachable?'ok':'';
   text('dev-sqlite','SQLite '+d.database.sqlite);text('dev-sample',localDate(d.sampleAt));
   text('dev-cpu',pct(d.cpuPercent));text('dev-ram',pct(d.memory.usedPercent));text('dev-disk',d.disk?fmtBytes(d.disk.availableBytes):'—');
   text('dev-ram-detail',fmtBytes(d.memory.totalBytes-d.memory.freeBytes)+' / '+fmtBytes(d.memory.totalBytes));text('dev-disk-detail',d.disk?fmtBytes(d.disk.availableBytes)+' tersedia / '+fmtBytes(d.disk.totalBytes):'Tidak tersedia');
   text('dev-uptime',dur(d.systemUptimeSeconds));text('dev-api-uptime',dur(d.apiUptimeSeconds));text('dev-version',d.version);
   text('dev-cloud-pill',window.CBSync.label(d.cloud));text('dev-cloud-card',window.CBSync.label(d.cloud));text('dev-cloud-ack',d.cloud?.lastAck?'ACK: '+localDate(d.cloud.lastAck):'Belum ada ACK');text('dev-sync-count',d.queue.pending+d.queue.sending+' tertunda · '+d.queue.error+' gagal · '+d.queue.acked+' ACK');text('dev-dev-pending',d.devices.pending+' menunggu');text('dev-dev-approved',d.devices.approved+' disetujui');text('dev-dev-revoked',d.devices.revoked+' dicabut');
   text('dev-data-state','Sampel aktual · pembaruan 5 detik');$('dev-data-state').classList.remove('dev-error');
   points.push({cpu:d.cpuPercent,ram:d.memory.usedPercent,t:d.sampleAt});points=points.slice(-12);chart();
   const rows=d.audit.map(a=>row([localDate(a.created_at),a.actor_role||'Sistem',actions[a.action]||a.action,'Tercatat']));
   if(!rows.length)rows.push(row(['—','—','Belum ada aktivitas teknis','—']));
   $('dev-audit-body').replaceChildren(...rows);
  }catch{if(active){text('dev-api-state','Terputus');$('dev-api-state').className='dev-pill';text('dev-server','Tidak terverifikasi');$('dev-server').className='';text('dev-db','Tidak terverifikasi');$('dev-db').className='';text('dev-data-state','Data terakhir mungkin tidak terbaru. Menunggu koneksi.');$('dev-data-state').classList.add('dev-error');}}
 }
 function hide(){window.CBSync?.hide();window.CBBackup?.hide();window.CBDevices?.hide();window.CBNotifications?.hide();window.CBDrawer?.hide();window.CBOperations?.hide();window.CBPrinter?.hide();window.CBInventory?.hide();window.CBStaff?.hide();active=false;clearInterval(timer);timer=null;points=[];$('developer-dashboard').hidden=true;document.body.classList.remove('dev-active');document.querySelector('.shell').hidden=false;}
 function show(user){if(user.role_id!=='SUPERADMIN'||!user.permissions?.includes('system.health.read')){hide();return false;}hide();active=true;document.querySelector('.shell').hidden=true;$('developer-dashboard').hidden=false;document.body.classList.add('dev-active');const name=user.full_name||user.username; text('dev-name',name);text('dev-welcome','Selamat datang, '+name);const initials=name.trim().split(/\s+/).slice(0,2).map(x=>x.charAt(0).toUpperCase()).join('');text('dev-avatar',initials);text('dev-db-check','Belum diperiksa pada sesi ini.');window.CBPrinter?.show(user);window.CBStaff?.show(user,'dev-staff-slot');window.CBInventory?.show(user,'dev-inventory-slot');window.CBOperations?.show(user,'dev-ops-slot');window.CBDrawer?.show(user,'dev-drawer-slot');window.CBNotifications?.show(user,'dev-notice-slot','notice-trigger-dev');window.CBDevices?.show(user,'dev-device-slot');window.CBBackup?.show();window.CBSync?.show();update();timer=setInterval(update,5000);return true;}
 function setMenu(open){$('dev-sidebar').classList.toggle('open',open);$('developer-dashboard').classList.toggle('nav-expanded',open);$('dev-menu').setAttribute('aria-expanded',String(open));}
 $('dev-menu').addEventListener('click',()=>setMenu(!$('dev-sidebar').classList.contains('open')));
 $('dev-sidebar-close').addEventListener('click',()=>{setMenu(false);$('dev-menu').focus();});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&$('dev-sidebar').classList.contains('open'))setMenu(false);});
 $('dev-logout').addEventListener('click',async()=>{const b=$('dev-logout');b.disabled=true;try{const r=await request('/api/auth/logout',{method:'POST'});if(r.ok||r.status===401){hide();location.reload();}else text('dev-data-state','Logout gagal.');}catch{text('dev-data-state','Logout gagal. Server belum terhubung.');}finally{b.disabled=false;}});
 $('dev-integrity').addEventListener('click',async()=>{const b=$('dev-integrity');b.disabled=true;try{const r=await request('/api/developer/health');text('dev-db-check',r.ok?'Quick check: '+r.data.database+' · SQLite '+r.data.sqlite:'Pemeriksaan gagal.');}catch{text('dev-db-check','Server tidak terhubung.');}finally{b.disabled=false;}});
 document.querySelectorAll('#developer-dashboard .dev-nav a').forEach(a=>a.addEventListener('click',()=>{if(matchMedia('(max-width:650px)').matches)setMenu(false);document.querySelectorAll('#developer-dashboard .dev-nav a').forEach(x=>x.classList.toggle('active',x===a));}));
 window.CBDeveloper={show,hide};
})();
