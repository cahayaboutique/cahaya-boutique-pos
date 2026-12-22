'use strict';
(()=>{
 const $=id=>document.getElementById(id);
 let active=false,selected=null,epoch=0;
 const message=(t,err=false)=>{$('barcode-message').textContent=t;$('barcode-message').classList.toggle('error',err);};
 function label(v,withPrice){
  const el=document.createElement('div');el.className='barcode-label';
  const name=document.createElement('div');name.className='barcode-product';name.textContent=v.name;
  const variant=document.createElement('div');variant.className='barcode-variant';variant.textContent=v.color+' / '+v.size;
  const canvas=document.createElement('canvas');window.CBCode128.draw(canvas,v.barcode);
  const num=document.createElement('div');num.className='barcode-number';num.textContent=v.barcode;
  el.append(name,variant,canvas,num);
  if(withPrice){const price=document.createElement('div');price.className='barcode-price';price.textContent='Rp '+v.price.toLocaleString('id-ID');el.append(price);}
  return el;
 }
 function refreshPreview(){
  $('barcode-preview-wrap').hidden=true;$('barcode-generate').hidden=!!selected?.barcode;
  if(!selected?.barcode)return;
  try{$('barcode-preview').replaceChildren(label(selected,$('barcode-print-form').elements.price.checked));$('barcode-preview-wrap').hidden=false;message('Barcode: '+selected.barcode);}
  catch(e){message(e.message,true);}
 }
 function show(profile){hide();active=profile.permissions.includes('barcode.manage');}
 function hide(){active=false;epoch++;selected=null;$('barcode-manage').hidden=true;$('barcode-preview').replaceChildren();$('barcode-print-form').reset();message('');}
 function open(variant){if(!active)return;epoch++;selected={...variant};$('barcode-manage').hidden=false;$('barcode-name').textContent=variant.name+' • '+variant.color+' / '+variant.size+' • '+variant.sku;message('');$('barcode-print-form').reset();refreshPreview();$('barcode-manage').scrollIntoView({block:'start'});}
 $('barcode-close').addEventListener('click',()=>{selected=null;epoch++;$('barcode-manage').hidden=true;});
 $('barcode-generate').addEventListener('click',async()=>{
  if(!active||!selected)return;const current=epoch,button=$('barcode-generate');button.disabled=true;
  try{const r=await fetch('/api/inventory/barcode',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({variantId:selected.id})});const d=await r.json();if(!r.ok)throw Error(d.error||'Barcode gagal dibuat.');if(active&&epoch===current){selected.barcode=d.barcode;refreshPreview();window.CBInventory?.reload();}}
  catch(e){if(active&&epoch===current)message(e.message,true);}finally{button.disabled=false;}
 });
 $('barcode-print-form').elements.price.addEventListener('change',refreshPreview);
 $('barcode-print-form').addEventListener('submit',e=>{
  e.preventDefault();if(!active||!selected?.barcode)return;const n=Number(e.target.elements.copies.value);if(!Number.isSafeInteger(n)||n<1||n>100)return;
  const area=$('barcode-print-area');try{const labels=Array.from({length:n},()=>label(selected,e.target.elements.price.checked));area.replaceChildren(...labels);document.body.classList.add('barcode-printing');window.print();}catch(e){message(e.message,true);document.body.classList.remove('barcode-printing');area.replaceChildren();}
 });
 window.addEventListener('afterprint',()=>{document.body.classList.remove('barcode-printing');$('barcode-print-area').replaceChildren();});
 window.CBBarcodes={show,hide,open};
})();
