import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
const routes=new Map([
 ['/',['index.html','text/html; charset=utf-8']],
 ['/ui/developer.css',['developer.css','text/css; charset=utf-8']],
 ['/ui/developer.js',['developer.js','text/javascript; charset=utf-8']],
 ['/ui/assets/decorations/sidebar-gold-wave.webp',['assets/decorations/sidebar-gold-wave.webp','image/webp']],
 ['/ui/assets/decorations/sidebar-ornament.webp',['assets/decorations/sidebar-ornament.webp','image/webp']],
 ['/ui/owner.css',['owner.css','text/css; charset=utf-8']],
 ['/ui/owner.js',['owner.js','text/javascript; charset=utf-8']],
 ['/ui/operations.js',['operations.js','text/javascript; charset=utf-8']],
 ['/ui/operations.css',['operations.css','text/css; charset=utf-8']],
 ['/ui/staff.css',['staff.css','text/css; charset=utf-8']],
 ['/ui/staff.js',['staff.js','text/javascript; charset=utf-8']],
 ['/ui/sync.js',['sync.js','text/javascript; charset=utf-8']],
 ['/ui/sync.css',['sync.css','text/css; charset=utf-8']],
 ['/ui/backup.js',['backup.js','text/javascript; charset=utf-8']],
 ['/ui/backup.css',['backup.css','text/css; charset=utf-8']],
 ['/ui/devices.js',['devices.js','text/javascript; charset=utf-8']],
 ['/ui/devices.css',['devices.css','text/css; charset=utf-8']],
 ['/ui/notifications.js',['notifications.js','text/javascript; charset=utf-8']],
 ['/ui/notifications.css',['notifications.css','text/css; charset=utf-8']],
 ['/ui/drawer.js',['drawer.js','text/javascript; charset=utf-8']],
 ['/ui/drawer.css',['drawer.css','text/css; charset=utf-8']],
 ['/ui/opname.js',['opname.js','text/javascript; charset=utf-8']],
 ['/ui/opname.css',['opname.css','text/css; charset=utf-8']],
 ['/ui/inventory.js',['inventory.js','text/javascript; charset=utf-8']],
 ['/ui/inventory.css',['inventory.css','text/css; charset=utf-8']],
 ['/ui/purchases.css',['purchases.css','text/css; charset=utf-8']],
 ['/ui/purchases.js',['purchases.js','text/javascript; charset=utf-8']],
 ['/ui/code128.js',['code128.js','text/javascript; charset=utf-8']],
 ['/ui/barcodes.js',['barcodes.js','text/javascript; charset=utf-8']],
 ['/ui/barcode.css',['barcode.css','text/css; charset=utf-8']],
 ['/ui/inventory-admin.css',['inventory-admin.css','text/css; charset=utf-8']],
 ['/ui/inventory-admin.js',['inventory-admin.js','text/javascript; charset=utf-8']],
 ['/ui/variant-choices.js',['variant-choices.js','text/javascript; charset=utf-8']],
 ['/ui/pos.js',['pos.js','text/javascript; charset=utf-8']],
 ['/ui/faktur.js',['faktur.js','text/javascript; charset=utf-8']],
 ['/ui/faktur.css',['faktur.css','text/css; charset=utf-8']],
 ['/ui/faktur-print.html',['faktur-print.html','text/html; charset=utf-8']],
 ['/ui/faktur-print.js',['faktur-print.js','text/javascript; charset=utf-8']],
 ['/ui/faktur-print.css',['faktur-print.css','text/css; charset=utf-8']],
 ['/ui/printer-settings.js',['printer-settings.js','text/javascript; charset=utf-8']],
 ['/ui/returns.js',['returns.js','text/javascript; charset=utf-8']],
 ['/ui/returns.css',['returns.css','text/css; charset=utf-8']],
 ['/ui/printer-settings.css',['printer-settings.css','text/css; charset=utf-8']],
 ['/ui/pos.css',['pos.css','text/css; charset=utf-8']],
 ['/ui/assets/branding/logo-struk-cb.png',['assets/branding/logo-struk-cb.png','image/png']],
 ['/ui/style.css',['style.css','text/css; charset=utf-8']],
 ['/ui/app.js',['app.js','text/javascript; charset=utf-8']],
 ['/ui/assets/branding/logo-cahaya-boutique.webp',['assets/branding/logo-cahaya-boutique.webp','image/webp']],
 ['/ui/assets/banners/banner-interior.webp',['assets/banners/banner-interior.webp','image/webp']],
 ['/ui/assets/avatars/avatar-hijab.webp',['assets/avatars/avatar-hijab.webp','image/webp']],
 ['/ui/assets/avatars/avatar-pria.webp',['assets/avatars/avatar-pria.webp','image/webp']]
]);
export function makeUiHandler(publicDir){
 // Resolve from a fixed allowlist, not a user-provided filesystem path.
 const files=new Map([...routes].map(([route,[name,type]])=>[route,[readFileSync(resolve(publicDir,name)),type]]));
 return (req,res,url)=>{
  if(req.method!=='GET'&&req.method!=='HEAD')return false;
  if(url.pathname==='/ui/receipt-page.css'){
   const w=url.searchParams.get('w'),h=url.searchParams.get('h');
   if(!['58','72','80'].includes(w)||!/^\d{2,4}$/.test(h??'')||Number(h)<30||Number(h)>1200){res.writeHead(400,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});res.end('Invalid receipt size');return true;}
   const css='@page{size:'+w+'mm '+Number(h)+'mm;margin:0}@page cb-receipt{size:'+w+'mm '+Number(h)+'mm;margin:0}';
   res.writeHead(200,{'Content-Type':'text/css; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(req.method==='HEAD'?undefined:css);return true;
  }
  const file=files.get(url.pathname);if(!file)return false;
  res.writeHead(200,{'Content-Type':file[1],'Content-Length':file[0].length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'"});
  res.end(req.method==='HEAD'?undefined:file[0]);return true;
 };
}
