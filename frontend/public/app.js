'use strict';
const $=id=>document.getElementById(id);
const labels={SUPERADMIN:'Developer Management Center',ADMIN:'Admin / Owner',KASIR:'Kasir',STOKER:'Stoker'};
async function request(path,opts={}){
 const res=await fetch(path,{credentials:'same-origin',cache:'no-store',...opts});let data;
 try{data=await res.json();}catch{data={};}
 return {ok:res.ok,status:res.status,data};
}
async function health(){
 try{const r=await request('/api/health');if(!r.ok||r.data.status!=='ok')throw Error();$('health').textContent='Server lokal aktif';$('health-dot').className='status-dot ok';}
 catch{$('health').textContent='Server lokal tidak terhubung';$('health-dot').className='status-dot bad';}
}
function loginView(){ window.CBInventory?.hide(); $('avatar').onerror=null;$('avatar').removeAttribute('src'); window.CBOwner?.hide(); window.CBDeveloper?.hide(); $('session-panel').hidden=true;$('login-panel').hidden=false;$('password').value='';$('password').type='password';$('toggle').textContent='Lihat';$('toggle').setAttribute('aria-pressed','false');$('toggle').setAttribute('aria-label','Tampilkan kata sandi');$('tech-result').textContent=''; $('session-message').textContent='';}
let currentProfile=null;
$('dev-open-owner').addEventListener('click',()=>{if(currentProfile?.role_id!=='SUPERADMIN')return;window.CBDeveloper.hide();window.CBOwner.show(currentProfile);window.scrollTo(0,0);});
$('owner-open-dev').addEventListener('click',()=>{if(currentProfile?.role_id!=='SUPERADMIN')return;window.CBOwner.hide();window.CBDeveloper.show(currentProfile);window.scrollTo(0,0);});
function profileView(user){
 currentProfile=user;
 window.CBOwner?.hide(false);
 if(window.CBDeveloper?.show(user))return;
 if(window.CBOwner?.show(user))return;
 if(window.CBInventory?.workspace(user))return;
 $('login-panel').hidden=true;$('session-panel').hidden=false;$('password').value='';$('login-message').textContent='';
 $('role').textContent=labels[user.role_id]||user.role_id||'Pengguna';
 $('session-heading').textContent='Halo, '+(user.full_name||user.username||'Pengguna');
 $('account').textContent='Akun: '+user.username;
 const style=String(user.avatar_style||'').toLowerCase();
 const asset=style==='hijab'?'avatar-hijab.webp':['pria','male'].includes(style)?'avatar-pria.webp':null;
 const personal=user.avatar_type==='personal';
 $('avatar').onerror=null;
 $('avatar').hidden=!asset&&!personal; $('initials').hidden=!!asset||personal;
 if(personal){
  $('avatar').onerror=()=>{$('avatar').onerror=null;if(asset){$('avatar').src='/ui/assets/avatars/'+asset;}else{$('avatar').hidden=true;$('initials').hidden=false;$('initials').textContent=(user.full_name||user.username||'U').trim().split(/\s+/).slice(0,2).map(x=>x.charAt(0).toUpperCase()).join('');}};
  $('avatar').src='/api/profile/avatar?id='+encodeURIComponent(user.id);
 }else if(asset){$('avatar').src='/ui/assets/avatars/'+asset;}else{$('avatar').removeAttribute('src');$('initials').textContent=(user.full_name||user.username||'U').trim().split(/\s+/).slice(0,2).map(x=>x.charAt(0).toUpperCase()).join('');}
 $('technical').hidden=!Array.isArray(user.permissions)||!user.permissions.includes('system.health.read');
}
async function refresh(){const r=await request('/api/auth/me');if(r.ok)profileView(r.data);else loginView();return r;}
$('toggle').addEventListener('click',()=>{const input=$('password'),show=input.type==='password';input.type=show?'text':'password';$('toggle').textContent=show?'Sembunyikan':'Lihat';$('toggle').setAttribute('aria-pressed',String(show));$('toggle').setAttribute('aria-label',show?'Sembunyikan kata sandi':'Tampilkan kata sandi');});
$('login-form').addEventListener('submit',async e=>{
 e.preventDefault();$('login-message').textContent='';$('login-button').disabled=true;
 try{const r=await request('/api/auth/login',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:$('username').value.trim(),password:$('password').value,deviceLabel:$('device-label').value.trim()||'Browser POS'})});
 if(r.ok){const me=await refresh();if(!me.ok)$('login-message').textContent='Sesi belum dapat diverifikasi.';}
 else{$('login-message').textContent=r.data.error==='device_pending'?'Perangkat terdaftar, menunggu persetujuan Superadmin.':r.data.error==='device_revoked'?'Akses perangkat dicabut. Hubungi Superadmin.':r.data.error==='device_required'?'Registrasi perangkat diperlukan.':r.status===429?'Terlalu banyak percobaan. Coba lagi setelah 15 menit.':r.status===401?'Username atau kata sandi tidak sesuai.':'Login gagal. Periksa koneksi server.';}
 }catch{$('login-message').textContent='Server lokal tidak dapat dihubungi.';}finally{$('password').value='';$('login-button').disabled=false;}
});
$('logout').addEventListener('click',async()=>{const b=$('logout');b.disabled=true;try{const r=await request('/api/auth/logout',{method:'POST'});if(r.ok||r.status===401){loginView();$('username').focus();}else $('session-message').textContent='Gagal keluar. Coba kembali.';}catch{$('session-message').textContent='Tidak dapat menghubungi server. Sesi belum dipastikan berakhir.';}finally{b.disabled=false;}});
$('technical').addEventListener('click',async()=>{const b=$('technical');b.disabled=true;try{const r=await request('/api/developer/health');$('tech-result').textContent=r.ok?'Database: '+r.data.database+' • SQLite '+r.data.sqlite:'Tidak dapat memeriksa database.';}catch{$('tech-result').textContent='Server tidak terhubung.';}finally{b.disabled=false;}});
health();refresh().catch(()=>{$('login-message').textContent='Server lokal tidak terhubung.';});
