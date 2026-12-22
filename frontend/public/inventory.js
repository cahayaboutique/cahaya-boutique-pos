'use strict';
(()=>{
 const $=id=>document.getElementById(id), forms=['inv-product-form','inv-variant-form','inv-receive-form'];
 let user=null, active=false, seq=0, debounce=null, timer=null, selectedProduct=null,selectedVariant=null, receiptId=null, receiptPayload=null,pendingBarcode=null,scanSeq=0;
 const variantChoices=['color','size'].map(name=>{const field=window.CBVariantChoices.field(name);$('inv-'+name+'-choice').append(field.label);return field;});
 const money=n=>new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}).format(n);
 function message(s,err=false){$('inv-message').textContent=s;$('inv-message').classList.toggle('error',err);}
 async function req(path,data){const response=await fetch(path,{credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const result=await response.json();if(!response.ok)throw Error(result.error||'Permintaan gagal.');return result;}
 const canWrite=()=>user?.permissions.includes('inventory.write'),canCost=()=>user?.permissions.includes('inventory.cost.read');
 function closeForms(){scanSeq++;pendingBarcode=null;$('inv-scan-panel').hidden=true;$('inv-scan-form').reset();$('inv-scan-status').textContent='';$('inv-scan-actions').replaceChildren();$('inv-variant-scan-status').textContent='';for(const id of forms){$(id).hidden=true;$(id).reset();}for(const choice of variantChoices)choice.sync();selectedProduct=null;selectedVariant=null;receiptId=null;receiptPayload=null;}
 function open(id){closeForms();$(id).hidden=false;$(id).scrollIntoView({block:'nearest'});$(id).querySelector('input')?.focus();}
  function openVariant(x,barcode=''){open('inv-variant-form');selectedProduct=x.id;$('inv-variant-product').textContent=x.name;$('inv-variant-barcode').value=barcode;if(barcode)$('inv-variant-form').elements.color.focus();}
 function openReceive(x){open('inv-receive-form');selectedVariant=x.id;$('inv-receive-name').textContent=x.name+' / '+x.color+' / '+x.size;}
 function scanButton(label,fn){const b=document.createElement('button');b.type='button';b.className='outline-button';b.textContent=label;b.addEventListener('click',fn);$('inv-scan-actions').append(b);}
 function openScan(){closeForms();$('inv-scan-panel').hidden=false;$('inv-scan-panel').scrollIntoView({block:'nearest'});$('inv-scan-code').focus();}
 async function scan(){
  if(!active||!canWrite()||$('inv-scan-panel').hidden)return;
  const code=$('inv-scan-code').value.trim(),n=++scanSeq;
  $('inv-scan-actions').replaceChildren();$('inv-scan-status').textContent='Memeriksa barcode…';
  if(!code){$('inv-scan-status').textContent='Masukkan barcode.';return;}
  try{
   const result=await req('/api/inventory/scan?barcode='+encodeURIComponent(code));
   if(!active||n!==scanSeq||$('inv-scan-panel').hidden)return;
   if(result.status==='found'){
    const x=result.variant;$('inv-scan-status').textContent=x.name+' • '+x.color+' / '+x.size+' • Stok '+x.quantity+' • Harga jual '+money(x.price);
    scanButton('+ Stok masuk',()=>openReceive(x));
    if(user.permissions.includes('purchase.manage'))scanButton('+ Pembelian supplier',()=>{closeForms();window.CBPurchases?.add(x);});
   }else if(result.status==='archived'){
    if(result.archive&&['ADMIN','SUPERADMIN'].includes(user.role_id)&&user.permissions.includes('inventory.manage')){
     const a=result.archive;
     $('inv-scan-status').textContent='Barcode diarsipkan: '+a.name+' / '+a.color+' / '+a.size+'. Anda dapat memulihkan langsung tanpa izin tambahan.';
     scanButton('Pulihkan data ini',async()=>{
      if(!active||n!==scanSeq)return;
      const note=prompt('Alasan pemulihan barcode '+code);if(!note?.trim())return;
      if(!confirm('Pulihkan '+a.name+' / '+a.color+' / '+a.size+'? '+(a.productArchived?'Produk induk dan varian lain yang tidak diarsipkan sendiri akan aktif kembali. ':'')+'Riwayat dan jumlah stok tidak berubah.'))return;
      $('inv-scan-actions').replaceChildren();$('inv-scan-status').textContent='Memulihkan arsip…';
      try{await req('/api/inventory/admin/restore-barcode',{barcode:code,variantId:a.id,productArchived:a.productArchived,variantArchived:a.variantArchived,reason:note});if(active&&n===scanSeq){message('Arsip dipulihkan. Stok tidak ditambah otomatis.');window.CBInventoryAdmin?.reload?.();await load();if(active&&n===scanSeq)await scan();}}catch(e){if(active&&n===scanSeq)$('inv-scan-status').textContent=e.message+' — scan ulang.';}
     });
    }else $('inv-scan-status').textContent='Barcode sudah terdaftar pada data arsip. Hubungi Admin atau Superadmin untuk pemulihan; jangan membuat duplikat.';
   }
   else{
    $('inv-scan-status').textContent='Barcode belum terdaftar. Pilih produk baru atau tambahkan varian pada produk yang sudah ada.';
    scanButton('Buat produk baru',()=>{open('inv-product-form');pendingBarcode=code;});
    scanButton('Pilih produk yang sudah ada',()=>{closeForms();pendingBarcode=code;$('inv-search').value='';message('Barcode '+code+' siap digunakan. Cari nama produk, lalu klik + Varian.');$('inv-search').focus();load();});
   }
  }catch(e){if(active&&n===scanSeq)$('inv-scan-status').textContent='Pemeriksaan gagal: '+e.message;}
 }
 async function checkVariantBarcode(){
  if(!active||!canWrite()||$('inv-variant-form').hidden)return;
  const code=$('inv-variant-barcode').value.trim(),n=++scanSeq,output=$('inv-variant-scan-status');
  if(!code){output.textContent='Barcode otomatis jika kosong.';return;}
  output.textContent='Memeriksa…';
  try{const result=await req('/api/inventory/scan?barcode='+encodeURIComponent(code));if(!active||n!==scanSeq||$('inv-variant-form').hidden)return;output.textContent=result.status==='new'?'Barcode belum terdaftar; lanjutkan isi varian.':result.status==='archived'?(result.archive?'Barcode ada di arsip. Gunakan Tambah barang → scan barcode → Pulihkan data ini.':'Barcode ada di arsip. Hubungi Admin atau Superadmin.'):'Barcode sudah digunakan: '+result.variant.name+' / '+result.variant.color+' / '+result.variant.size+'. Gunakan Tambah barang untuk stok masuk.';}catch(e){if(active&&n===scanSeq)output.textContent='Pemeriksaan gagal: '+e.message;}
 }
 function row(values){const tr=document.createElement('tr');for(const val of values){const td=document.createElement('td');td.textContent=String(val??'—');tr.append(td);}return tr;}
 function action(tr,label,fn){const td=document.createElement('td'),b=document.createElement('button');b.type='button';b.className='staff-action';b.textContent=label;b.addEventListener('click',fn);td.append(b);tr.append(td);}
 function blank(target,n,label){const tr=row([label]);tr.firstChild.colSpan=n;target.append(tr);}
 function render(data){
  for(const k of ['products','variants','units','empty'])$('inv-'+k).textContent=data.totals[k].toLocaleString('id-ID');
  const p=$('inv-product-rows'),v=$('inv-variant-rows');p.replaceChildren();v.replaceChildren();
  if(canWrite()){
   for(const x of data.products){const tr=row([x.code,x.name,x.category]);action(tr,'+ Varian',()=>{openVariant(x,pendingBarcode||'');});window.CBInventoryAdmin?.productActions(tr.lastElementChild,x);p.append(tr);}
   if(!data.products.length)blank(p,4,'Produk belum ditemukan.');
  }
  for(const x of data.variants){
   const values=[x.name,x.sku+(x.barcode?' / '+x.barcode:''),x.color,x.size];if(canCost())values.push(money(x.cost));values.push(money(x.price),x.reserved?x.quantity+' (ditahan '+x.reserved+', tersedia '+x.available+')':x.quantity);
   const tr=row(values);if(canWrite()){
    action(tr,'+ Stok',()=>{openReceive(x);});
    if(user.permissions.includes('barcode.manage')){const b=document.createElement('button');b.type='button';b.className='staff-action barcode-action';b.textContent=x.barcode?'Cetak barcode':'Buat barcode';b.addEventListener('click',()=>window.CBBarcodes?.open(x));tr.lastElementChild.append(b);}
    if(user.permissions.includes('purchase.manage')){const b=document.createElement('button');b.type='button';b.className='staff-action purchase-add-line';b.textContent='+ Pembelian';b.addEventListener('click',()=>window.CBPurchases?.add(x));tr.lastElementChild.append(b);}
    window.CBInventoryAdmin?.variantActions(tr.lastElementChild,x);
   }else if(user?.role_id==='KASIR'&&user.permissions.includes('pos.sell'))action(tr,'+ Keranjang',()=>window.CBPos?.add(x));v.append(tr);
  }
  if(!data.variants.length)blank(v,6+Number(canCost())+Number(canWrite()||(user?.role_id==='KASIR'&&user.permissions.includes('pos.sell'))),'Belum ada varian yang cocok.');
 }
 async function load(){const n=++seq;try{const result=await req('/api/inventory?q='+encodeURIComponent($('inv-search').value.trim()));if(active&&n===seq)render(result);}catch(e){if(active&&n===seq)message('Data tidak dapat dimuat: '+e.message,true);}}
 function hide(){if(active&&['KASIR','STOKER'].includes(user?.role_id))window.CBNotifications?.hide();window.CBOpname?.hide();window.CBReturns?.hide();window.CBFaktur?.hide();window.CBPos?.hide();window.CBInventoryAdmin?.hide();window.CBBarcodes?.hide();window.CBPurchases?.hide();active=false;seq++;clearTimeout(debounce);clearInterval(timer);closeForms();$('inventory-manage').hidden=true;$('inventory-workspace').hidden=true;$('inv-product-rows').replaceChildren();$('inv-variant-rows').replaceChildren();}
 function show(profile,slot){if(!profile?.permissions?.includes('inventory.read'))return false;hide();user=profile;active=true;$(slot).append($('inventory-manage'));$('inventory-manage').hidden=false;$('inv-search').value='';$('inv-add').hidden=!canWrite();$('inv-product-list').hidden=!canWrite();$('inv-action-head').hidden=!canWrite()&&!(profile.role_id==='KASIR'&&profile.permissions.includes('pos.sell'));$('inv-cost-head').hidden=!canCost();message('');window.CBInventoryAdmin?.show(profile);window.CBBarcodes?.show(profile);window.CBPurchases?.show(profile);window.CBFaktur?.show(profile);window.CBReturns?.show(profile,slot);window.CBOpname?.show(profile);load();timer=setInterval(()=>{if(active&&!document.hidden)load();},15000);return true;}
 function workspace(profile){if(!['KASIR','STOKER'].includes(profile.role_id)||!show(profile,'inv-work-slot'))return false;document.querySelector('.shell').hidden=true;$('inventory-workspace').hidden=false;$('inv-work-role').textContent=profile.role_id==='STOKER'?'STOKER • INVENTORY CENTER':'KASIR • POINT OF SALE';$('inv-work-name').textContent=profile.full_name||profile.username;const avatar=$('inv-work-avatar'),builtin=profile.avatar_style==='hijab'?'avatar-hijab.webp':profile.avatar_style==='pria'?'avatar-pria.webp':null;avatar.hidden=false;avatar.onerror=()=>{avatar.onerror=null;if(builtin&&profile.avatar_type==='personal')avatar.src='/ui/assets/avatars/'+builtin;else avatar.hidden=true;};if(profile.avatar_type==='personal')avatar.src='/api/profile/avatar?id='+encodeURIComponent(profile.id);else if(builtin)avatar.src='/ui/assets/avatars/'+builtin;else{avatar.removeAttribute('src');avatar.hidden=true;}$('inv-work-note').textContent=profile.role_id==='KASIR'?'Scan barcode, kelola keranjang, dan bayar tunai.':'Kelola produk, varian dan stok masuk.';window.CBPos?.show(profile);window.CBNotifications?.show(profile,'work-notice-slot','notice-trigger-work');return true;}
 $('inv-work-logout').addEventListener('click',async()=>{try{await req('/api/auth/logout',{});hide();location.reload();}catch(e){message(e.message,true);}});
 $('inv-refresh').addEventListener('click',load);$('inv-search').addEventListener('input',()=>{clearTimeout(debounce);debounce=setTimeout(load,200);});$('inv-search').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();clearTimeout(debounce);load();}});
 $('inv-add').addEventListener('click',openScan);
 $('inv-scan-form').addEventListener('submit',e=>{e.preventDefault();scan();});
 $('inv-scan-code').addEventListener('input',()=>{scanSeq++;$('inv-scan-actions').replaceChildren();$('inv-scan-status').textContent='';});
 $('inv-scan-manual').addEventListener('click',()=>open('inv-product-form'));
 $('inv-variant-barcode').addEventListener('input',()=>{scanSeq++;$('inv-variant-scan-status').textContent='';});
 $('inv-variant-barcode').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();checkVariantBarcode();}});
 $('inv-variant-check').addEventListener('click',checkVariantBarcode);document.querySelectorAll('.inv-cancel').forEach(b=>b.addEventListener('click',closeForms));
 async function submit(e,path,make){e.preventDefault();if(!active||!canWrite())return;const button=e.target.querySelector('button[type=submit]');button.disabled=true;try{const data=make(new FormData(e.target));const result=await req(path,data);if(!active)return;const scanned=pendingBarcode;closeForms();if(path==='/api/inventory/products'){openVariant(result,scanned||'');message('Produk berhasil disimpan. Lengkapi varian.');}else message('Data berhasil disimpan.');await load();}catch(e){if(active)message(e.message,true);}finally{button.disabled=false;}}
 $('inv-product-form').addEventListener('submit',e=>submit(e,'/api/inventory/products',f=>({code:f.get('code'),name:f.get('name'),category:f.get('category')})));
 $('inv-variant-form').addEventListener('submit',e=>submit(e,'/api/inventory/variants',f=>({productId:selectedProduct,sku:f.get('sku'),barcode:f.get('barcode'),color:window.CBVariantChoices.read(f,'color'),size:window.CBVariantChoices.read(f,'size'),cost:Number(f.get('cost')),price:Number(f.get('price'))})));
 $('inv-receive-form').addEventListener('submit',e=>submit(e,'/api/inventory/receive',f=>{const data={variantId:selectedVariant,quantity:Number(f.get('quantity')),reference:f.get('reference')};const serialized=JSON.stringify(data);if(receiptPayload!==serialized){receiptPayload=serialized;receiptId=crypto.randomUUID();}return {...data,requestId:receiptId};}));
 window.CBInventory={show,hide,workspace,reload:load};
})();
