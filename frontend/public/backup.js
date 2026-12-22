'use strict';
(()=>{
 const $=id=>document.getElementById(id),date=s=>s?new Date(s).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB':'—',size=n=>Number.isFinite(n)?(n/1048576).toFixed(2)+' MB':'—';
 let active=false,generation=0,page=1,pages=1,busy=false,timer;
 async function req(path,data){const r=await fetch('/api/backups/'+path,{cache:'no-store',credentials:'same-origin',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const j=await r.json();if(!r.ok)throw Error(j.error||'Backup tidak tersedia.');return j;}
 function message(s){$('backup-message').textContent=s;}
 function controls(){for(const id of ['backup-create','backup-refresh','backup-prev','backup-next'])$(id).disabled=busy||(id==='backup-prev'&&page<=1)||(id==='backup-next'&&page>=pages);document.querySelectorAll('#backup-list button').forEach(b=>b.disabled=busy);}
 function td(tr,value){const node=document.createElement('td');node.textContent=value;tr.append(node);return node;}
 function draw(d){page=d.page;pages=d.pages;$('backup-page').textContent='Halaman '+page+'/'+pages+' · '+d.count+' backup';$('backup-auto-status').textContent=d.automatic?'Aktif saat server berjalan':'Tidak aktif';
 $('backup-last-card').textContent=d.last?date(d.last.createdAt):'Belum tersedia';$('backup-last-note').textContent=d.recent?.action==='system.backup.failed'?'Percobaan terakhir gagal':d.storageError?'Folder backup bermasalah':d.last?size(d.last.bytes)+' · snapshot lokal':'Belum ada snapshot';$('backup-last-status').textContent=$('backup-last-note').textContent;
 const rows=d.rows.map(x=>{const tr=document.createElement('tr');td(tr,x.id);td(tr,date(x.createdAt));td(tr,({manual:'Manual',auto:'Otomatis','before-restore':'Sebelum restore'})[x.kind]||'—');td(tr,size(x.bytes));td(tr,x.available?'Tersedia · skema '+x.schemaVersion:'File bermasalah');const cell=td(tr,'');if(x.available){const b=document.createElement('button');b.type='button';b.className='outline-button';b.textContent='Verifikasi';b.addEventListener('click',()=>perform('verify',{id:x.id}));cell.append(b);}return tr;});
 if(!rows.length){const tr=document.createElement('tr');const cell=td(tr,'Belum ada backup.');cell.colSpan=6;rows.push(tr);}$('backup-list').replaceChildren(...rows);controls();}
 async function load(){const token=generation;if(!active||busy)return;try{const d=await req('list?page='+page);if(active&&token===generation)draw(d);}catch(e){if(active&&token===generation)message(e.message);}}
 async function perform(path,data){if(!active||busy)return;const token=generation;busy=true;controls();message(path==='create'?'Backup sedang dibuat...':'Memverifikasi checksum dan integritas...');
 try{const r=await req(path,data);if(active&&generation===token){message(path==='create'?'Backup berhasil: '+r.id:'Backup terverifikasi: '+r.id);page=1;}}catch(e){if(active&&generation===token)message(e.message);}finally{if(generation===token){busy=false;controls();load();}}}
 function hide(){active=false;generation++;busy=false;clearInterval(timer);timer=null;}
 function show(){hide();active=true;page=1;message('');load();timer=setInterval(()=>{if(!document.hidden)load();},30000);}
 $('backup-create').addEventListener('click',()=>perform('create',{}));$('backup-refresh').addEventListener('click',load);
 $('backup-prev').addEventListener('click',()=>{if(page>1){page--;load();}});$('backup-next').addEventListener('click',()=>{if(page<pages){page++;load();}});
 window.CBBackup={show,hide};
})();
