'use strict';
(()=>{
 const $=id=>document.getElementById(id),form=$('printer-form'),fields=['printer_name','connection','paper_width','page_profile','font_size'];
 let active=false,epoch=0,busy=false,queues=[];
 const msg=s=>$('printer-message').textContent=s;
 async function request(path,data){const res=await fetch('/api/printer/'+path,{credentials:'same-origin',cache:'no-store',...(data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})});const out=await res.json();if(!res.ok)throw Error(out.error||'Permintaan gagal');return out;}
 function updateProfile(){const w=form.elements.paper_width.value;form.elements.page_profile.disabled=w==='58';if(w==='58')form.elements.page_profile.value='STANDARD';}
 function display(d){for(const k of fields)form.elements[k].value=String(d[k]);updateProfile();}
 function enable(on){for(const e of form.querySelectorAll('input,select,button'))e.disabled=!on;if(on)updateProfile();}
 async function show(user){hide();if(user?.role_id!=='SUPERADMIN')return;active=true;const n=epoch;enable(false);msg('Memuat pengaturan…');try{const d=await request('settings');if(active&&n===epoch){display(d);enable(true);msg('Pengaturan tersimpan digunakan pada halaman struk.');}}catch(e){if(active&&n===epoch)msg(e.message);}}
 function hide(){active=false;epoch++;busy=false;queues=[];$('printer-queues').replaceChildren(new Option('Pilih printer Windows',''));form.reset();enable(false);msg('');}
 form.elements.paper_width.addEventListener('change',updateProfile);
 $('printer-queues').addEventListener('change',()=>{const x=queues[Number($('printer-queues').value)];if($('printer-queues').value!==''&&x){form.elements.printer_name.value=x.name;if(/^USB/i.test(x.port))form.elements.connection.value='USB';msg(x.name+' · '+x.driver+' · '+x.port+' (status antrean: '+x.status+').');}});
 $('printer-detect').addEventListener('click',async()=>{if(!active||busy)return;const n=epoch;busy=true;$('printer-detect').disabled=true;msg('Membaca antrean Windows…');try{const d=await request('queues');if(active&&n===epoch){queues=d.printers;$('printer-queues').replaceChildren(new Option('Pilih printer Windows',''),...queues.map((x,i)=>new Option(x.name+' — '+x.port,String(i))));msg(d.message);}}catch(e){if(active&&n===epoch)msg(e.message);}finally{if(active&&n===epoch){busy=false;$('printer-detect').disabled=false;}}});
 async function save(reset=false){if(!active||busy)return;const n=epoch;busy=true;const v=Object.fromEntries(fields.map(k=>[k,form.elements[k].value]));v.paper_width=Number(v.paper_width);v.font_size=Number(v.font_size);enable(false);try{const d=await request('settings',reset?{reset:true}:v);if(active&&n===epoch){display(d);msg('Pengaturan disimpan. Buka struk baru untuk menggunakannya.');}}catch(e){if(active&&n===epoch)msg(e.message);}finally{if(active&&n===epoch){busy=false;enable(true);}}}
 form.addEventListener('submit',e=>{e.preventDefault();save();});
 $('printer-reset').addEventListener('click',()=>{if(confirm('Kembalikan profil printer ke pengaturan awal?'))save(true);});
 $('printer-test').addEventListener('click',()=>{if(!active||busy)return;const tab=window.open('/ui/faktur-print.html?type=test','_blank');if(!tab){msg('Izinkan pop-up untuk tes cetak.');return;}tab.opener=null;msg('Tes memakai pengaturan tersimpan, bukan transaksi penjualan.');});
 window.CBPrinter={show,hide};
})();
