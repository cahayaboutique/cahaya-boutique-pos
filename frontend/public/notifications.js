'use strict';
(()=>{
 const $=id=>document.getElementById(id),panel=$('notification-center'),labels={stock:'Persediaan',return:'Retur',opname:'Stok opname',cash:'Kas',sync:'Sinkronisasi',backup:'Backup',device:'Perangkat'};
 const allowedTargets=new Set(['inventory-manage','opname-panel','return-panel','drawer-history','dev-cloud','dev-backup','device-panel']);
 let active=false,actor=null,trigger=null,epoch=0,seq=0,timer=null,page=1,pages=1,rows=[],marking=false;
 const el=(tag,v)=>{const e=document.createElement(tag);if(v!==undefined)e.textContent=v;return e;};
 function button(text,fn){const b=el('button',text);b.type='button';b.className='outline-button';b.addEventListener('click',fn);return b;}
 async function req(path,data){const r=await fetch('/api/notifications'+path,{cache:'no-store',credentials:'same-origin',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const j=await r.json();if(!r.ok)throw Error(j.error||'Notifikasi tidak dapat dimuat.');return j;}
 function badge(n){if(!trigger)return;const b=trigger.querySelector('.notice-badge');b.textContent=n===null?'?':n>99?'99+':String(n);b.dataset.zero=String(n===0);trigger.setAttribute('aria-label','Notifikasi, '+(n===null?'status belum tersedia':n+' belum dibaca'));}
 function nav(x){if(!active||!allowedTargets.has(x.target))return;if(x.target.startsWith('dev-')&&actor?.role_id==='SUPERADMIN'&&!$('owner-dashboard').hidden)$('owner-open-dev').click();const target=$(x.target);if(!target||target.hidden)return;if(x.query&&x.target==='inventory-manage'){const q=$('inv-search');q.value=x.query;q.dispatchEvent(new Event('input',{bubbles:true}));}
  for(let p=target.parentElement;p;p=p.parentElement)if(p.tagName==='DETAILS')p.open=true;
  target.scrollIntoView({block:'start'});if(x.target==='inventory-manage')$('inv-search')?.focus({preventScroll:true});
 }
 function render(){
  const list=$('notice-list');list.replaceChildren();
  for(const x of rows){const card=el('article');card.className='notification-row';card.dataset.severity=x.severity;card.dataset.read=String(!!x.is_read);
   const info=el('div'),state=el('span',(x.is_read?'Dibaca':'Belum dibaca')+' · '+(x.severity==='critical'?'Penting':x.severity==='warning'?'Perlu tindakan':'Informasi')+' · '+labels[x.category]);state.className='notification-state';
   info.append(state,el('h3',x.title),el('p',x.detail));if(x.at){const date=el('p',new Date(x.at).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB');date.className='dev-note';info.append(date);}
   const controls=el('div');controls.className='notification-actions';controls.append(button('Buka modul',()=>nav(x)));if(!x.is_read){const b=button('Tandai dibaca',()=>mark([x]));b.disabled=marking;controls.append(b);}card.append(info,controls);list.append(card);
  }
  if(!rows.length)list.append(el('p','Tidak ada notifikasi yang sesuai.'));
  $('notice-mark-page').disabled=marking||!rows.some(x=>!x.is_read);
 }
 async function load(){if(!active||marking)return;const tag=epoch,n=++seq;try{
  const q=new URLSearchParams({page:String(page),category:$('notice-category').value,unread:$('notice-unread').checked?'1':'0'});const d=await req('?'+q);if(!active||tag!==epoch||n!==seq)return;
  badge(d.unread);page=d.page;pages=d.pages;rows=d.rows;$('notice-info').textContent=d.unread+' belum dibaca · '+d.total+' notifikasi saat ini · Stok menipis ≤ '+d.stockThreshold+' unit fisik.';
  $('notice-page').textContent='Halaman '+page+' / '+pages;$('notice-prev').disabled=page<=1;$('notice-next').disabled=page>=pages;render();
 }catch(e){if(active&&tag===epoch&&n===seq){badge(null);$('notice-info').textContent='Gagal memperbarui notifikasi: '+e.message;}}}
 async function mark(items){if(!active||marking||!items.length)return;const tag=epoch;marking=true;seq++;render();try{await req('/read',{items:items.map(x=>({id:x.id,revision:x.revision}))});}catch(e){if(tag===epoch)$('notice-info').textContent=e.message;}finally{if(tag===epoch){marking=false;load();}}}
 function close(){panel.hidden=true;trigger?.setAttribute('aria-expanded','false');}
 function hide(){active=false;epoch++;seq++;clearInterval(timer);close();if(trigger){trigger.hidden=true;trigger=null;}actor=null;rows=[];marking=false;render();$('notice-info').textContent='';$('notice-page').textContent='';}
 function show(a,slot,buttonId){hide();if(!a?.permissions?.includes('notifications.read'))return;actor=a;active=true;trigger=$(buttonId);trigger.hidden=false;badge(null);$(slot).append(panel);
  const c=$('notice-category');c.replaceChildren(el('option','Semua'));c.firstChild.value='all';const cats=a.role_id==='SUPERADMIN'?Object.keys(labels):a.role_id==='ADMIN'?['stock','return','opname','cash']:a.role_id==='STOKER'?['stock','return','opname']:['return','cash'];
  for(const k of cats){const o=el('option',labels[k]);o.value=k;c.append(o);}c.value='all';$('notice-unread').checked=false;$('notice-system').hidden=a.role_id!=='SUPERADMIN';page=1;load();timer=setInterval(()=>{if(active&&!document.hidden)load();},15000);}
 for(const k of ['dev','owner','work'])$('notice-trigger-'+k).addEventListener('click',()=>{if(!active)return;if(!panel.hidden){close();return;}panel.hidden=false;trigger.setAttribute('aria-expanded','true');load();panel.scrollIntoView({block:'start'});});
 $('notice-close').addEventListener('click',close);$('notice-refresh').addEventListener('click',load);$('notice-category').addEventListener('change',()=>{page=1;load();});$('notice-unread').addEventListener('change',()=>{page=1;load();});
 $('notice-prev').addEventListener('click',()=>{if(page>1){page--;load();}});$('notice-next').addEventListener('click',()=>{if(page<pages){page++;load();}});$('notice-mark-page').addEventListener('click',()=>mark(rows.filter(x=>!x.is_read)));
 window.CBNotifications={show,hide};
})();
