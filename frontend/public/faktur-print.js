'use strict';
(()=>{
 const $=id=>document.getElementById(id),paper=$('receipt-paper'),button=$('print-now'),widthInput=$('paper-width');
 const args=new URLSearchParams(location.search),type=args.get('type'),id=args.get('id');
 const rp=n=>Number(n).toLocaleString('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0}),when=v=>new Date(v).toLocaleString('id-ID',{timeZone:'Asia/Jakarta'})+' WIB';
 const methods={CASH:'Tunai',QRIS:'QRIS',TRANSFER:'Transfer',DEBIT:'Debit',CREDIT:'Kartu Kredit'};
 let settings=null,detail=null,stylesheet=null,prepared=false,pending=false,sequence=0;
 const status=s=>$('print-status').textContent=s;
 function el(tag,text,cls=''){const e=document.createElement(tag);if(text!==undefined)e.textContent=text;if(cls)e.className=cls;return e;}
 const p=(text,cls='')=>el('p',text,cls);
 function line(label,value,bold=false){const e=el('div',undefined,'line'+(bold?' total':''));e.append(el('span',label),el('span',value));return e;}
 async function req(path,data){const res=await fetch('/api/faktur/'+path,{credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const out=await res.json();if(!res.ok)throw Error(out.error||'Permintaan gagal.');return out;}
 async function renderReturn(d){
 const h=d.header,logo=el('img',undefined,'logo');logo.src='/ui/assets/branding/logo-struk-cb.png';logo.alt='Cahaya Boutique';
 paper.replaceChildren(logo,p('STRUK RETUR','center total'),p(h.faktur_no,'center total'),p('Faktur asli: '+h.original_faktur,'center meta'),p(when(h.created_at),'center meta'),p('Kasir: '+h.actor,'center meta'),el('hr'),p('Barang kembali','total'));
 for(const x of d.items)paper.append(p(x.name+' ('+x.size+'/'+x.color+')'),line(x.quantity+' × '+rp(x.unit_price),rp(x.subtotal)));
 paper.append(p('Kondisi: '+(h.condition==='DAMAGED'?'Rusak':'Layak jual')),p('Alasan: '+h.reason),el('hr'));
 if(d.replacement){const x=d.replacement;paper.append(p('Barang pengganti','total'),p(x.name),line(x.quantity+' × '+rp(x.unit_price),rp(x.subtotal)),el('hr'));}
 paper.append(line('Nilai barang kembali',rp(h.total)),line('Nilai pengganti',rp(h.replacement_value)),line(h.difference<0?'Refund':h.difference>0?'Tambahan bayar':'Selisih',rp(Math.abs(h.difference)),true),p('Metode: '+methods[h.method],'center meta'));
 if(d.print_count>1)paper.append(p('CETAK ULANG • '+d.print_count,'center meta'));
 const canvas=el('canvas',undefined,'barcode');window.CBCode128.draw(canvas,h.faktur_no);paper.append(el('hr'),canvas,p(h.faktur_no,'center meta'),el('hr'),p('Terima kasih','center'));
 try{await logo.decode();}catch{logo.replaceWith(p('CAHAYA BOUTIQUE','center total'));}document.title='Retur '+h.faktur_no+' — Cahaya Boutique';
 }
 async function returnReq(path,data){const res=await fetch('/api/returns/'+path,{credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const out=await res.json();if(!res.ok)throw Error(out.error||'Permintaan gagal.');return out;}
 async function render(d){if(d.type==='return')return renderReturn(d);
  const h=d.header,logo=el('img',undefined,'logo');logo.src='/ui/assets/branding/logo-struk-cb.png';logo.alt='Cahaya Boutique';const test=d.type==='test',sales=d.type==='sale'||test;
  paper.replaceChildren(logo,p('Fashion & Hijab','center meta'),p('jl. cipayung no.5b cipayung','center meta'),p('IG: cahaya | FB: cahaya | TikTok: cahaya','center meta'),p('HP / WA: 085770724556','center meta'),el('hr'),p(test?'TES CETAK — BUKAN TRANSAKSI':'FAKTUR '+(sales?'PENJUALAN':'PEMBELIAN'),'center total'),p(h.faktur_no,'center total'),p(when(h.created_at),'center meta'),p((sales?'Kasir: ':'Petugas: ')+h.actor,'center meta'));
  if(!sales)paper.append(p('Supplier: '+h.supplier,'center meta'),p('Nota supplier: '+(h.supplier_note||'—'),'center meta'));
  if(d.print_count>1)paper.append(p('CETAK ULANG • '+d.print_count,'center meta'));
  paper.append(el('hr'));
  for(const x of d.items){const item=el('div',undefined,'item');item.append(p(x.name+' ('+x.size+'/'+x.color+')'),line(x.quantity+' x '+rp(x.unit_price),rp(x.subtotal)));paper.append(item);}
  paper.append(el('hr'),line('Subtotal',rp(h.total)));if(sales)paper.append(line('Diskon',rp(0)));paper.append(line('TOTAL',rp(h.total),true));
  if(sales)paper.append(line('Dibayar ('+(methods[h.method]||h.method)+')',rp(h.paid)),line('Kembali',rp(h.change_due)));
  const canvas=el('canvas',undefined,'barcode');window.CBCode128.draw(canvas,h.faktur_no);paper.append(el('hr'),canvas,p(h.faktur_no,'center meta'),el('hr'),p(test?'TES PRINTER • Tidak tercatat sebagai penjualan':sales?'Terima kasih sudah berbelanja':'Bukti penerimaan barang','center'));
  // Failing logo must not make the entire receipt unprintable.
  try{await logo.decode();}catch{logo.replaceWith(p('CAHAYA BOUTIQUE','center total'));}
  document.title='Faktur '+h.faktur_no+' — Cahaya Boutique';
 }
 async function prepare(){
  const tag=++sequence;prepared=false;button.disabled=true;const width=widthInput.value==='58'?58:80;
  paper.className='receipt-'+width+' font-'+settings.font_size;const pageWidth=width===80&&settings.page_profile==='POS80'?72:width;
  const height=Math.max(30,Math.ceil(paper.getBoundingClientRect().height*25.4/96+3));
  if(height>1200)throw Error('Struk terlalu panjang. Periksa dukungan printer roll.');
  const link=el('link');link.rel='stylesheet';link.href='/ui/receipt-page.css?w='+pageWidth+'&h='+height;
  try{await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(Error('Gagal memuat pengaturan ukuran struk.')),5000);link.onload=()=>{clearTimeout(timer);resolve();};link.onerror=()=>{clearTimeout(timer);reject(Error('Ukuran struk gagal dimuat.'));};document.head.append(link);});}
  catch(e){link.remove();throw e;}
  if(tag!==sequence){link.remove();return;}
  stylesheet?.remove();stylesheet=link;prepared=true;button.disabled=pending;
  status('Printer: '+settings.printer_name+' ('+settings.connection+') • roll '+width+' mm • halaman '+pageWidth+' × '+height+' mm. Pilih printer tersebut, margin None, skala 100%.');
 }
 widthInput.value=args.get('width')==='58'?'58':'80';
 widthInput.addEventListener('change',()=>{if(!detail||pending)return;prepare().catch(e=>status(e.message));});
 $('close-preview').addEventListener('click',()=>window.close());
 async function printReceipt(auto=false){
  if(!detail||!prepared||pending)return;pending=true;button.disabled=true;widthInput.disabled=true;
  try{
   if(type!=='test'){const result=type==='return'?await returnReq('print',{id,width:Number(widthInput.value)}):await req('print',{type,id,width:Number(widthInput.value),auto});detail=result;await render(detail);await prepare();if(result.auto_skipped){status('Faktur sudah pernah diminta cetak. Gunakan Cetak struk jika perlu cetak ulang.');return;}}
   // Keep the receipt and stylesheet mounted for the lifetime of the preview tab.
   // Edge can return from window.print() before it captures the document.
   if(!prepared)throw Error('Struk belum siap.');
   window.print();status('Permintaan cetak dikirim. Mode Edge dan printer default menentukan apakah dialog muncul; periksa hasil cetak fisik.');
  }catch(e){status(e.message);}
  finally{pending=false;button.disabled=!prepared;widthInput.disabled=false;}
 }
 button.addEventListener('click',()=>printReceipt(false));
 (async()=>{try{
  if(!['sale','purchase','test','return'].includes(type)||(type!=='test'&&!id))throw Error('Faktur tidak valid.');
  const config=await fetch('/api/printer/settings',{credentials:'same-origin',cache:'no-store'});if(!config.ok)throw Error('Pengaturan printer tidak tersedia.');settings=await config.json();
  widthInput.value=['58','80'].includes(args.get('width'))?args.get('width'):String(settings.paper_width);
  if(type==='test'){const res=await fetch('/api/printer/test',{credentials:'same-origin',cache:'no-store'});if(!res.ok)throw Error('Tes printer hanya untuk Superadmin.');detail=await res.json();}
  else if(type==='return')detail=await returnReq('receipt?id='+encodeURIComponent(id));else detail=await req('preview?type='+encodeURIComponent(type)+'&id='+encodeURIComponent(id));await render(detail);await prepare();
  if(type==='sale'&&args.get('auto')==='1'&&prepared){await printReceipt(true);}
  else if(type==='sale'&&args.get('quick')==='1'&&prepared){args.delete('quick');window.history.replaceState(null,'',location.pathname+'?'+args.toString());await printReceipt(false);}
 }catch(e){status(e.message);}})();
})();
