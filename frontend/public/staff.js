'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 let active=false,sequence=0,isDeveloper=false,archiveView=false;
 function msg(t,error=false){$('staff-message').textContent=t;$('staff-message').classList.toggle('error',error);}
 async function request(path,opts={}){const r=await fetch(path,{credentials:'same-origin',cache:'no-store',...opts});let data={};try{data=await r.json();}catch{}return {ok:r.ok,status:r.status,data};}
 const post=data=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 function passwordPolicy(){const minimum=5;for(const id of ['staff-password','staff-confirm'])$(id).minLength=minimum;$('staff-password-help').textContent='Minimal '+minimum+' karakter, bebas huruf, angka, atau simbol. Khusus development lokal. Gunakan kata sandi yang lebih panjang untuk akun penting.';}
 function form(open){$('staff-form').hidden=!open;$('staff-add').setAttribute('aria-expanded',String(open));if(!open)$('staff-form').reset();else $('staff-name').focus();passwordPolicy();}
 function td(value,cls){const el=document.createElement('td');el.textContent=value;if(cls)el.className=cls;return el;}
 function avatarFallback(name,imgName){
  if(imgName){const img=document.createElement('img');img.src='/ui/assets/avatars/'+imgName;img.alt='';return img;}
  const span=document.createElement('span');span.className='staff-initial';span.textContent=name.trim().split(/\s+/).slice(0,2).map(s=>s.charAt(0).toUpperCase()).join('');return span;
 }
 const avatarUrl=id=>'/api/profile/avatar?id='+encodeURIComponent(id);
 async function photoPixels(file){
  if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>10*1024*1024)throw Error('Pilih JPG, PNG, atau WebP maksimal 10 MB.');
  const bitmap=await createImageBitmap(file);
  try{
   const canvas=document.createElement('canvas');canvas.width=192;canvas.height=192;
   const ctx=canvas.getContext('2d');if(!ctx)throw Error('Pemrosesan foto tidak tersedia.');
   const side=Math.min(bitmap.width,bitmap.height);
   ctx.drawImage(bitmap,(bitmap.width-side)/2,(bitmap.height-side)/2,side,side,0,0,192,192);
   return ctx.getImageData(0,0,192,192).data;
  }finally{bitmap.close();}
 }
 function photoActions(last,u){
  const group=document.createElement('div');group.className='staff-photo-actions';
  const input=document.createElement('input');input.type='file';input.accept='image/jpeg,image/png,image/webp';input.hidden=true;
  const choose=document.createElement('button');choose.type='button';choose.className='staff-action';choose.textContent=u.avatar_type==='personal'?'Ganti foto':'Tambah foto';choose.setAttribute('aria-label',choose.textContent+' '+u.username);
  choose.addEventListener('click',()=>input.click());
  input.addEventListener('change',async()=>{
   const file=input.files?.[0];input.value='';if(!file)return;
   choose.disabled=true;msg('Menyiapkan foto...');
   try{
    const pixels=await photoPixels(file);if(!active)return;
    const result=await request(avatarUrl(u.id),{method:'POST',headers:{'Content-Type':'application/octet-stream'},body:pixels});
    if(!active)return;
    if(!result.ok){msg(result.data.error||'Foto gagal disimpan.',true);return;}
    msg('Foto pribadi berhasil disimpan.');await load();
   }catch(e){if(active)msg('Foto tidak dapat diproses atau disimpan. '+(e.message||''),true);}finally{choose.disabled=false;}
  });
  group.append(input,choose);
  if(u.avatar_type==='personal'){
   const remove=document.createElement('button');remove.type='button';remove.className='staff-action';remove.textContent='Hapus foto';
   remove.setAttribute('aria-label','Hapus foto '+u.username);
   remove.addEventListener('click',async()=>{
    if(!confirm('Kembalikan avatar bawaan untuk '+u.username+'?'))return;
    remove.disabled=true;choose.disabled=true;
    try{const result=await request(avatarUrl(u.id),{method:'DELETE'});if(!active)return;if(result.ok){msg('Avatar bawaan dipulihkan.');await load();}else msg(result.data.error||'Foto gagal dihapus.',true);}
    catch{if(active)msg('Server tidak terhubung.',true);}finally{remove.disabled=false;choose.disabled=false;}
   });group.append(remove);
  }last.append(group);
 }
 function render(rows){
  const container=$('staff-list');container.replaceChildren();
  if(!rows.length){const tr=document.createElement('tr'),cell=td(archiveView?'Belum ada akun terhapus.':isDeveloper?'Belum ada akun pengguna.':'Belum ada akun Kasir atau Stoker.','owner-table-empty');cell.colSpan=6;tr.append(cell);container.append(tr);return;}
  for(const u of rows){
   const tr=document.createElement('tr'),cell=document.createElement('td'),profile=document.createElement('div');profile.className='staff-profile';
   const name=u.full_name||u.username;let icon;
   const imgName=u.avatar_style==='hijab'?'avatar-hijab.webp':u.avatar_style==='pria'?'avatar-pria.webp':null;
   if(u.avatar_type==='personal'){icon=document.createElement('img');icon.src=avatarUrl(u.id);icon.alt='';icon.addEventListener('error',()=>icon.replaceWith(avatarFallback(name,imgName)),{once:true});}
   else icon=avatarFallback(name,imgName);
   const label=document.createElement('span');label.textContent=name;profile.append(icon,label);cell.append(profile);tr.append(cell,td(u.username),td(u.role_id),td(u.archived_at?'Terhapus (arsip)':u.active?'Aktif':'Nonaktif',u.active?'staff-active':'staff-inactive'),td(String(u.active_sessions)));
   const last=document.createElement('td');
   if(archiveView){
    const restore=document.createElement('button');restore.type='button';restore.className='staff-action';restore.textContent='Pulihkan akun';
    restore.addEventListener('click',()=>archiveAction(restore,u,false));last.append(restore);tr.append(last);container.append(tr);continue;
   }
   const button=document.createElement('button');button.type='button';button.className='staff-action';button.textContent=u.active?'Nonaktifkan':'Aktifkan';button.addEventListener('click',async()=>{
    if(!confirm((u.active?'Nonaktifkan':'Aktifkan')+' akun '+u.username+'?'+(u.active?' Sesi aktif akan dicabut.':'')))return;
    button.disabled=true;try{const r=await request('/api/owner/staff/status',post({id:u.id,active:!u.active}));if(!active)return;if(r.ok){msg('Status akun berhasil diperbarui.');await load();}else msg(r.data.error||'Gagal memperbarui status akun.',true);}catch{if(active)msg('Server tidak terhubung.',true);}finally{button.disabled=false;}
   });last.append(button);if(u.role_id!=='ADMIN')photoActions(last,u);if(isDeveloper){const remove=document.createElement('button');remove.className='staff-action staff-delete';remove.type='button';remove.textContent='Hapus akun';remove.addEventListener('click',()=>archiveAction(remove,u,true));const group=document.createElement('div');group.className='staff-photo-actions';group.append(remove);last.append(group);}tr.append(last);container.append(tr);
  }
 }
 async function archiveAction(button,u,archived){
  if(!isDeveloper)return;
  if(!confirm((archived?'Hapus akun ':'Pulihkan akun ')+u.username+'? '+(archived?'Akun masuk arsip dan seluruh sesi dicabut. Riwayat tetap tersimpan.':'Akun dipulihkan dalam status nonaktif.')))return;
  button.disabled=true;try{const result=await request('/api/owner/staff/archive',post({id:u.id,archived}));if(!active)return;if(result.ok){msg(archived?'Akun berhasil dihapus dari daftar aktif.':'Akun dipulihkan. Aktifkan kembali bila diperlukan.');await load();}else msg(result.data.error||'Tindakan gagal.',true);}
  catch{if(active)msg('Server tidak terhubung.',true);}finally{button.disabled=false;}
 }
 function updateArchiveView(){ $('staff-archive-toggle').hidden=!isDeveloper;$('staff-archive-toggle').textContent=archiveView?'Daftar pengguna':'Lihat Arsip';$('staff-archive-note').hidden=!archiveView;$('staff-add').hidden=archiveView;if(archiveView)form(false);$('staff-title-label').textContent=archiveView?'Arsip Pengguna':isDeveloper?'Kelola Pengguna':'Kelola Karyawan';}
 async function load(){const requestId=++sequence;try{const r=await request('/api/owner/staff'+(archiveView?'?archive=1':''));if(!active||requestId!==sequence)return;if(!r.ok)throw Error();render(r.data.staff);}catch{if(active&&requestId===sequence)msg('Daftar akun belum dapat dimuat.',true);}}
 function show(user,slot='owner-staff-slot'){
  active=true;isDeveloper=user?.role_id==='SUPERADMIN';archiveView=false;$(slot).append($('staff-manage'));
  const roles=[['KASIR','Kasir'],['STOKER','Stoker']];if(isDeveloper)roles.unshift(['ADMIN','Admin / Owner']);
  $('staff-role').replaceChildren(...roles.map(([value,label])=>new Option(label,value)));
  $('staff-title-label').textContent=isDeveloper?'Kelola Pengguna':'Kelola Karyawan';
  $('staff-add').textContent=isDeveloper?'+ Tambah pengguna':'+ Tambah karyawan';
  $('staff-manage').hidden=false;updateArchiveView();form(false);msg('');load();
 }
 function hide(){active=false;sequence++;$('staff-manage').hidden=true;form(false);$('staff-list').replaceChildren();msg('');}
 $('staff-role').addEventListener('change',passwordPolicy);
 $('staff-add').addEventListener('click',()=>form($('staff-form').hidden));
 $('staff-cancel').addEventListener('click',()=>form(false));
 $('staff-refresh').addEventListener('click',load);
 $('staff-archive-toggle').addEventListener('click',()=>{if(!isDeveloper)return;archiveView=!archiveView;updateArchiveView();$('staff-list').replaceChildren();msg('');load();});
 $('staff-form').addEventListener('submit',async e=>{
  e.preventDefault();const pwd=$('staff-password').value;
  if(pwd!==$('staff-confirm').value){msg('Konfirmasi kata sandi tidak sama.',true);return;}
  const b=$('staff-submit');b.disabled=true;msg('');
  try{const r=await request('/api/owner/staff',post({username:$('staff-username').value.trim(),fullName:$('staff-name').value.trim(),role:$('staff-role').value,avatarStyle:$('staff-avatar').value,password:pwd}));
   if(!active)return;
   if(r.ok){form(false);msg('Akun karyawan berhasil dibuat.');await load();}else msg(r.data.error||'Gagal membuat akun.',true);
  }catch{if(active)msg('Server tidak terhubung.',true);}finally{$('staff-password').value='';$('staff-confirm').value='';b.disabled=false;}
 });
 window.CBStaff={show,hide};
})();
