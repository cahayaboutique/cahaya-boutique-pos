'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 let active=false,epoch=0,seq=0,selection=null,requestId=null,serialized=null;
 const msg=(s,err=false)=>{$('inv-admin-message').textContent=s;$('inv-admin-message').classList.toggle('error',err);};
 const labels={'inventory.product.edited':'Edit produk','inventory.variant.edited':'Edit varian / harga','inventory.stock.corrected':'Koreksi stok','inventory.product.archived':'Hapus produk','inventory.variant.archived':'Hapus varian','inventory.product.restored':'Pulihkan produk','inventory.variant.restored':'Pulihkan varian'};
 async function req(path,data){const resp=await fetch('/api/inventory/admin/'+path,{credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const out=await resp.json();if(!resp.ok)throw Error(out.error||'Permintaan gagal.');return out;}
 function row(values){const tr=document.createElement('tr');for(const value of values){const td=document.createElement('td');td.textContent=value;tr.append(td);}return tr;}
 function action(td,label,fn,danger=false){const b=document.createElement('button');b.type='button';b.className='staff-action inv-admin-action'+(danger?' inv-admin-danger':'');b.textContent=label;b.addEventListener('click',fn);td.append(b);}
 function blank(target,n,text){const tr=row([text]);tr.firstChild.colSpan=n;target.append(tr);}
 function summary(raw){try{const x=JSON.parse(raw);if(!x)return '—';const names={name:'Nama',category:'Kategori',color:'Warna',size:'Ukuran',cost:'Modal',price:'Jual',quantity:'Stok',archived:'Arsip',code:'Kode',sku:'SKU'};return Object.entries(x).filter(([k])=>k in names).map(([k,v])=>names[k]+': '+(typeof v==='boolean'?(v?'Ya':'Tidak'):v)).join(' • ')||'—';}catch{return '—';}}
 async function load(){const n=++seq;try{const [a,h]=await Promise.all([req('archives'),req('history')]);if(!active||n!==seq)return;
  const ar=$('inv-admin-archives'),hr=$('inv-admin-history');ar.replaceChildren();hr.replaceChildren();
  for(const [kind,list] of [['product',a.products],['variant',a.variants]])for(const x of list){const tr=row([kind==='product'?'Produk':'Varian',x.code||x.sku,x.name+(x.color?' / '+x.color+' / '+x.size:''),x.reason]);const td=document.createElement('td');action(td,'Pulihkan',()=>open('restore',x,kind));tr.append(td);ar.append(tr);}
  if(!ar.children.length)blank(ar,5,'Belum ada data terarsip.');
  for(const x of h)hr.append(row([new Date(x.created_at).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'}),x.username||'Sistem',labels[x.action]||x.action,summary(x.before_json),summary(x.after_json),x.reason||'—']));
  if(!hr.children.length)blank(hr,6,'Belum ada koreksi.');
 }catch(e){if(active&&n===seq)msg(e.message,true);}}
 function close(){selection=null;requestId=null;serialized=null;$('inv-admin-form').hidden=true;$('inv-admin-form').reset();$('inv-admin-fields').replaceChildren();}
 function field(name,label,value,max,type='text'){const l=document.createElement('label');l.textContent=label;const i=document.createElement('input');i.name=name;i.type=type;i.required=true;i.value=value;if(type==='number'){i.min=0;i.max=max;i.step=1;}else i.maxLength=max;l.append(i);$('inv-admin-fields').append(l);}
 function open(type,x,kind){if(!active)return;close();selection={type,x,kind};msg('');$('inv-admin-form').hidden=false;
  $('inv-admin-title').textContent=({product:'Edit produk',variant:'Edit varian / harga',stock:'Koreksi stok',archive:'Hapus ke arsip',restore:'Pulihkan arsip'})[type]+' — '+(x.sku||x.code||x.name);
  $('inv-admin-submit').textContent=type==='archive'?'Hapus ke arsip':type==='restore'?'Pulihkan':'Simpan koreksi';
  if(type==='product'){field('name','Nama produk',x.name,120);field('category','Kategori',x.category,80);}
  if(type==='variant'){for(const name of ['color','size'])$('inv-admin-fields').append(window.CBVariantChoices.field(name,x[name]).label);field('cost','Harga modal (Rp)',x.cost,1000000000,'number');field('price','Harga jual (Rp)',x.price,1000000000,'number');
   const l=document.createElement('label');l.textContent='Markup harga modal (%) — opsional';const m=document.createElement('input');m.type='number';m.min=0;m.max=10000;m.step='0.01';m.placeholder='Contoh: 25';l.append(m);$('inv-admin-fields').append(l);
   const group=document.createElement('div');group.className='inv-markup-action';const calculate=document.createElement('button');calculate.type='button';calculate.className='outline-button';calculate.textContent='Hitung harga jual';calculate.addEventListener('click',()=>{
    const form=$('inv-admin-form'),cost=Number(form.elements.cost.value),percent=Number(m.value);
    if(form.elements.cost.value===''||m.value===''||!Number.isSafeInteger(cost)||cost<0||!Number.isFinite(percent)||percent<0||percent>10000){msg('Masukkan modal dan markup yang valid.',true);return;}
    const price=Math.round(cost*(1+percent/100));if(!Number.isSafeInteger(price)||price>1000000000){msg('Harga hasil markup terlalu besar.',true);return;}
    form.elements.price.value=price;msg('Harga jual hasil markup: Rp '+price.toLocaleString('id-ID')+'. Periksa lalu simpan.');
   });group.append(calculate);$('inv-admin-fields').append(group);
  }
  if(type==='stock'){field('target','Stok baru (stok awal '+x.quantity+')',x.quantity,Number.MAX_SAFE_INTEGER,'number');}
  if(type==='archive'){const p=document.createElement('p');p.textContent='Produk/varian harus memiliki stok 0. Riwayat pembelian dan audit tidak ikut terhapus.';$('inv-admin-fields').append(p);}
  $('inv-admin-form').scrollIntoView({block:'start'});$('inv-admin-form').querySelector('input')?.focus();
 }
 function productActions(td,x){if(!active)return;action(td,'Edit produk',()=>open('product',x));action(td,'Hapus produk',()=>open('archive',x,'product'),true);}
 function variantActions(td,x){if(!active)return;action(td,'Edit varian',()=>open('variant',x));action(td,'Koreksi stok',()=>open('stock',x));action(td,'Hapus varian',()=>open('archive',x,'variant'),true);}
 function show(profile){hide();if(!profile?.permissions?.includes('inventory.manage'))return;active=true;$('inventory-admin-panel').hidden=false;load();}
 function hide(){active=false;epoch++;seq++;close();$('inventory-admin-panel').hidden=true;$('inv-admin-archives').replaceChildren();$('inv-admin-history').replaceChildren();msg('');}
 $('inv-admin-cancel').addEventListener('click',close);$('inv-admin-history-refresh').addEventListener('click',load);
 $('inv-admin-form').addEventListener('submit',async e=>{e.preventDefault();if(!selection||!active)return;const {type,x,kind}=selection,f=new FormData(e.target),reason=f.get('reason'),btn=$('inv-admin-submit'),current=epoch;let path,data={id:x.id,reason};
  if(type==='product'){path='product';Object.assign(data,{name:f.get('name'),category:f.get('category')});}
  else if(type==='variant'){path='variant';Object.assign(data,{color:window.CBVariantChoices.read(f,'color'),size:window.CBVariantChoices.read(f,'size'),cost:Number(f.get('cost')),price:Number(f.get('price'))});}
  else if(type==='stock'){path='stock';Object.assign(data,{expected:x.quantity,target:Number(f.get('target'))});if(!confirm('Ubah stok '+x.quantity+' menjadi '+data.target+'?'))return;const key=JSON.stringify(data);if(serialized!==key){serialized=key;requestId=crypto.randomUUID();}data.requestId=requestId;}
  else{path='archive';Object.assign(data,{kind,archived:type==='archive'});if(!confirm(type==='archive'?'Hapus data dari katalog aktif (arsip)?':'Pulihkan data ke katalog?'))return;}
  btn.disabled=true;try{await req(path,data);if(active&&current===epoch){close();msg('Perubahan berhasil disimpan.');load();window.CBInventory?.reload();}}catch(e){if(active&&current===epoch)msg(e.message,true);}finally{btn.disabled=false;}
 });
 window.CBInventoryAdmin={show,hide,productActions,variantActions,reload:load};
})();
