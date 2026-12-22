'use strict';
(()=>{
 const custom='__cb_custom__';
 const choices={
  color:['Biru','Merah','Kuning','Hitam','Putih','Hijau','Random'],
  size:['XXS','XS','S','M','L','XL','XXL','3XL','4XL','5XL','6XL','All Size','Free Size','Jumbo','Random']
 };
 function field(name,value=''){
  const label=document.createElement('label');label.textContent=name==='color'?'Warna':'Ukuran';
  const select=document.createElement('select');select.name=name;select.required=true;
  function option(key,text){const o=document.createElement('option');o.value=key;o.textContent=text;select.append(o);}
  option('',name==='color'?'Pilih warna':'Pilih ukuran');
  for(const choice of choices[name])option(choice,name==='color'?choice.toUpperCase():choice);
  option(custom,'Lainnya — isi manual');
  const input=document.createElement('input');input.type='text';input.name=name+'_custom';input.maxLength=name==='color'?60:40;input.placeholder=name==='color'?'Masukkan warna':'Masukkan ukuran';input.setAttribute('aria-label',input.placeholder);
  function sync(){const manual=select.value===custom;input.hidden=!manual;input.disabled=!manual;input.required=manual;if(!manual)input.value='';}
  select.addEventListener('change',()=>{sync();if(!input.hidden)input.focus();});
  label.append(select,input);
  const initial=value&&choices[name].includes(value)?value:value?custom:'';
  // Preserve the current selection on reset, including legacy custom values.
  for(const o of select.options)o.defaultSelected=o.value===initial;
  select.value=initial;
  if(initial===custom){input.value=value;input.defaultValue=value;}
  sync();
  return {label,select,sync};
 }
 function read(formData,name){const value=formData.get(name);if(value!==custom)return value;return String(formData.get(name+'_custom')??'').trim();}
 window.CBVariantChoices={field,read};
})();
