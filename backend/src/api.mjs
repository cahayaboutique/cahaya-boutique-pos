import {deviceList,deviceSessions,changeDevice,renameDevice,revokeDeviceSession,setDevicePolicy} from './devices.mjs';
import {notificationList,markNotifications} from './notifications.mjs';
import {recordCash,drawerDetail,drawerShifts} from './cash-drawer.mjs';
import {searchOpname,listOpname,detailOpname,submitOpname,decideOpname} from './opname.mjs';
import {createServer} from 'node:http';
import {returnLookup,replacementLookup,returnList,createReturn,inspectReturn,decideReturn,cancelReturn,settleReturn,returnReceipt} from './returns.mjs';
import {readPrinter,savePrinter,printerQueues,testReceipt} from './printer.mjs';
import {lookupFaktur,recentFaktur,requestPrint,previewFaktur} from './faktur.mjs';
import {holdList,saveHold,resumeHold,cancelHold} from './holds.mjs';
import {shiftStatus,openShift,closeShift,scanProduct,checkout} from './pos.mjs';
import {canManageInventory,editProduct,editVariant,correctStock,setArchive,restoreBarcode,archives,history} from './inventory-admin.mjs';
import {assignBarcode} from './barcode.mjs';
import {canPurchase,suppliers,createSupplier,createPurchase,purchaseHistory,purchaseDetail} from './purchases.mjs';
import {catalog,createProduct,createVariant,receiveStock,lookupBarcode} from './inventory.mjs';
import {developerStatus} from './monitor.mjs';
import {emptyStock,report,reportPdf} from './operations.mjs';
import {ownerStatus} from './owner-status.mjs';
import {staffList,createStaff,setStaffActive,canManageStaff,archiveStaff} from './staff.mjs';
import {canManageAvatar,readAvatarPixels,getAvatar,changeAvatar} from './avatar.mjs';
import {login,logout,session,sessionSeconds} from './auth.mjs';

const cookie='cb_dev_session',deviceCookie='cb_dev_device';

function reply(res,status,data,headers={}){
  res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers});
  res.end(JSON.stringify(data));
}

function sessionToken(req){
  return (req.headers.cookie??'').split(';').map(x=>x.trim()).find(x=>x.startsWith(cookie+'='))?.slice(cookie.length+1);
}

function clientDevice(req){
  return (req.headers.cookie??'').split(';').map(x=>x.trim()).find(x=>x.startsWith(deviceCookie+'='))?.slice(deviceCookie.length+1);
}

function setDeviceCookie(token,secure=false){
  return deviceCookie+'='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age=31536000'+(secure?'; Secure':'');
}

function setCookie(token,age,secure=false){
  return cookie+'='+token+'; HttpOnly; SameSite=Strict; Path=/; Max-Age='+age+(secure?'; Secure':'');
}

async function body(req){
  if(req.headers['content-type']?.split(';')[0]!=='application/json')throw Object.assign(Error('JSON required'),{status:415});
  const chunks=[];let size=0;
  for await(const part of req){
    size+=part.length;
    if(size>8192){throw Object.assign(Error('Request too large'),{status:413});}
    chunks.push(part);
  }
  try{return JSON.parse(Buffer.concat(chunks).toString('utf8'));}
  catch{throw Object.assign(Error('Invalid JSON'),{status:400});}
}

export function createApi(db,{staticHandler=null,backups=null,sync=null,allowedHosts=[],allowedOrigins=[],trustProxy=false,cookieSecure=false}={}){
  const normalizedHosts=new Set((Array.isArray(allowedHosts)?allowedHosts:[]).map(h=>String(h).trim().toLowerCase()).filter(Boolean));
  const normalizedOrigins=new Set((Array.isArray(allowedOrigins)?allowedOrigins:[]).map(o=>String(o).trim().toLowerCase()).filter(Boolean));
  let failed=0,windowStart=Date.now();

  const server=createServer(async(req,res)=>{
    try{
      const port=server.address()?.port;
      const loopbackHost='127.0.0.1:'+port;
      const reqHost=String(req.headers.host??'').toLowerCase();
      const hostOk=reqHost===loopbackHost||normalizedHosts.has(reqHost);
      if(!hostOk)return reply(res,403,{error:'invalid_host'});

      const reqOrigin=req.headers.origin?String(req.headers.origin).toLowerCase():'';
      if(reqOrigin){
        const originOk=reqOrigin==='http://'+loopbackHost||normalizedOrigins.has(reqOrigin);
        if(!originOk)return reply(res,403,{error:'invalid_origin'});
      }

      const forwardedProto=String(req.headers['x-forwarded-proto']??'').split(',')[0].trim().toLowerCase();
      const proto=trustProxy&&(forwardedProto==='https'||forwardedProto==='http')?forwardedProto:(reqHost===loopbackHost?'http':'https');
      const baseHost=reqHost!==loopbackHost?reqHost:loopbackHost;
      const isSecure=cookieSecure||proto==='https';

      const url=new URL(req.url,${proto}://${baseHost});
      const method=req.method, route=url.pathname;

      if(staticHandler?.(req,res,url))return;
      if(method==='GET'&&route==='/api/health')return reply(res,200,{status:'ok',environment:process.env.NODE_ENV||'development'});

      if(method==='POST'&&route==='/api/auth/login'){
        if(Date.now()-windowStart>=15*60*1000){failed=0;windowStart=Date.now();}
        if(failed>=5)return reply(res,429,{error:'too_many_attempts'});
        const data=await body(req);
        const result=login(db,data?.username,data?.password,{deviceToken:clientDevice(req),deviceLabel:data?.deviceLabel});
        if(!result){failed++;return reply(res,401,{error:'invalid_credentials'});}
        failed=0;
        if(result.blocked){
          const headers=result.deviceToken
            ?{'Set-Cookie':[setCookie('',0,isSecure),setDeviceCookie(result.deviceToken,isSecure)]}
            :{'Set-Cookie':setCookie('',0,isSecure)};
          return reply(res,403,{error:result.blocked},headers);
        }
        const cookies=result.deviceToken
          ?[setCookie(result.token,sessionSeconds,isSecure),setDeviceCookie(result.deviceToken,isSecure)]
          :setCookie(result.token,sessionSeconds,isSecure);
        return reply(res,200,{status:'authenticated'},{'Set-Cookie':cookies});
      }

      if(!['/api/auth/me','/api/auth/logout','/api/developer/health','/api/developer/status','/api/owner/status','/api/owner/empty-stock','/api/owner/report','/api/owner/report.pdf','/api/owner/staff','/api/owner/staff/status','/api/owner/staff/archive','/api/profile/avatar','/api/cloud/list','/api/cloud/retry','/api/backups/list','/api/backups/create','/api/backups/verify','/api/devices/list','/api/devices/sessions','/api/devices/status','/api/devices/rename','/api/devices/revoke-session','/api/devices/policy','/api/notifications','/api/notifications/read','/api/drawer/shifts','/api/drawer/detail','/api/drawer/record','/api/opname/search','/api/opname/list','/api/opname/detail','/api/opname/submit','/api/opname/decide','/api/inventory','/api/inventory/products','/api/inventory/variants','/api/inventory/receive','/api/purchase/suppliers','/api/purchase/history','/api/purchase/detail','/api/purchase/receive','/api/inventory/barcode','/api/inventory/scan','/api/pos/shift','/api/pos/shift/open','/api/pos/shift/close','/api/pos/scan','/api/pos/checkout','/api/pos/holds','/api/pos/holds/save','/api/pos/holds/resume','/api/pos/holds/cancel','/api/returns/lookup','/api/returns/replacement','/api/returns/list','/api/returns/create','/api/returns/inspect','/api/returns/decide','/api/returns/cancel','/api/returns/settle','/api/returns/receipt','/api/returns/print','/api/printer/settings','/api/printer/queues','/api/printer/test','/api/faktur/lookup','/api/faktur/preview','/api/faktur/recent','/api/faktur/print','/api/inventory/admin/product','/api/inventory/admin/variant','/api/inventory/admin/stock','/api/inventory/admin/archive','/api/inventory/admin/restore-barcode','/api/inventory/admin/archives','/api/inventory/admin/history'].includes(route))return reply(res,404,{error:'not_found'});

      const user=session(db,sessionToken(req),clientDevice(req));
      if(!user)return reply(res,401,{error:'authentication_required'});

      if(route.startsWith('/api/cloud/')){
        if(user.role_id!=='SUPERADMIN'||!user.permissions.includes('system.health.read'))return reply(res,403,{error:'forbidden'});
        if(!sync)return reply(res,503,{error:'Jalankan server UI untuk sinkronisasi.'});
        if(method==='GET'&&route.endsWith('/list'))return reply(res,200,sync.list(user,Number(url.searchParams.get('page')||1)));
        if(method==='POST'&&route.endsWith('/retry')){await body(req);const current=session(db,sessionToken(req),clientDevice(req));if(!current)return reply(res,401,{error:'authentication_required'});return reply(res,200,sync.retry(current));}
        return reply(res,405,{error:'method_not_allowed'});
      }

      if(route.startsWith('/api/backups/')){
        if(user.role_id!=='SUPERADMIN'||!user.permissions.includes('system.health.read'))return reply(res,403,{error:'forbidden'});
        if(!backups)return reply(res,503,{error:'Modul backup tidak aktif pada server ini.'});
        if(method==='GET'&&route.endsWith('/list'))return reply(res,200,backups.list(user,Number(url.searchParams.get('page')||1)));
        if(method==='POST'){
          const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));
          if(!current)return reply(res,401,{error:'authentication_required'});
          if(route.endsWith('/create'))return reply(res,201,backups.manual(current));
          if(route.endsWith('/verify'))return reply(res,200,backups.check(current,input?.id));
        }
        return reply(res,405,{error:'method_not_allowed'});
      }

      if(route.startsWith('/api/devices/')){
        const page=Number(url.searchParams.get('page')||1);
        if(method==='GET'&&route.endsWith('/list'))return reply(res,200,deviceList(db,user,page));
        if(method==='GET'&&route.endsWith('/sessions'))return reply(res,200,deviceSessions(db,user,url.searchParams.get('id'),page));
        const op={'/api/devices/status':changeDevice,'/api/devices/rename':renameDevice,'/api/devices/revoke-session':revokeDeviceSession,'/api/devices/policy':setDevicePolicy}[route];
        if(method==='POST'&&op){const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));if(!current)return reply(res,401,{error:'authentication_required'});return reply(res,200,op(db,current,input));}
        return reply(res,405,{error:'method_not_allowed'});
      }

      if(route==='/api/notifications'&&method==='GET')return reply(res,200,{...notificationList(db,user,{page:Number(url.searchParams.get('page')||1),category:url.searchParams.get('category')||'all',unread:url.searchParams.get('unread')==='1'}),backupActive:!!backups,cloudActive:!!sync?.stats().enabled});
      if(route==='/api/notifications/read'&&method==='POST'){const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));if(!current)return reply(res,401,{error:'authentication_required'});return reply(res,200,markNotifications(db,current,input));}

      if(route.startsWith('/api/drawer/')){
        const page=Number(url.searchParams.get('page')||1);
        if(method==='GET'&&route.endsWith('/shifts'))return reply(res,200,drawerShifts(db,user,page));
        if(method==='GET'&&route.endsWith('/detail'))return reply(res,200,drawerDetail(db,user,url.searchParams.get('id'),page));
        if(method==='POST'&&route.endsWith('/record')){const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));if(!current)return reply(res,401,{error:'authentication_required'});return reply(res,200,recordCash(db,current,input));}
        return reply(res,405,{error:'method_not_allowed'});
      }

      if(route.startsWith('/api/opname/')){
        if(method==='GET'&&route.endsWith('/search'))return reply(res,200,searchOpname(db,user,url.searchParams.get('q')));
        if(method==='GET'&&route.endsWith('/list'))return reply(res,200,listOpname(db,user));
        if(method==='GET'&&route.endsWith('/detail'))return reply(res,200,detailOpname(db,user,url.searchParams.get('id')));
        const op={'/api/opname/submit':submitOpname,'/api/opname/decide':decideOpname}[route];
        if(method==='POST'&&op){const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));if(!current)return reply(res,401,{error:'authentication_required'});return reply(res,200,op(db,current,input));}
        return reply(res,405,{error:'method_not_allowed'});
      }

      if(route.startsWith('/api/returns/')){
        if(method==='GET'&&route.endsWith('/lookup'))return reply(res,200,returnLookup(db,user,url.searchParams.get('q')));
        if(method==='GET'&&route.endsWith('/replacement'))return reply(res,200,replacementLookup(db,user,url.searchParams.get('q')));
        if(method==='GET'&&route.endsWith('/list'))return reply(res,200,returnList(db,user));
        if(method==='GET'&&route.endsWith('/receipt'))return reply(res,200,returnReceipt(db,user,url.searchParams.get('id')));
        if(method==='POST'){
          const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));
          if(!current)return reply(res,401,{error:'authentication_required'});
          if(route.endsWith('/print'))return reply(res,200,returnReceipt(db,current,input?.id,input?.width??0));
          const op={'/api/returns/create':createReturn,'/api/returns/inspect':inspectReturn,'/api/returns/decide':decideReturn,'/api/returns/cancel':cancelReturn,'/api/returns/settle':settleReturn}[route];
          if(op)return reply(res,200,op(db,current,input));
        }
        return reply(res,405,{error:'method_not_allowed'});
      }

      if(route.startsWith('/api/printer/')){
        if(method==='GET'&&route.endsWith('/settings'))return reply(res,200,readPrinter(db));
        if(method==='GET'&&route.endsWith('/queues'))return reply(res,200,await printerQueues(user));
        if(method==='GET'&&route.endsWith('/test'))return reply(res,200,testReceipt(user));
        if(method==='POST'&&route.endsWith('/settings')){
          if(user.role_id!=='SUPERADMIN')return reply(res,403,{error:'forbidden'});
          const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));
          if(!current)return reply(res,401,{error:'authentication_required'});
          return reply(res,200,savePrinter(db,current,input));
        }
        return reply(res,405,{error:'method_not_allowed'});
      }

      if(route.startsWith('/api/faktur/')){
        if(method==='GET'&&route.endsWith('/preview'))return reply(res,200,previewFaktur(db,user,url.searchParams.get('type'),url.searchParams.get('id')));
        if(method==='GET'&&route.endsWith('/lookup'))return reply(res,200,lookupFaktur(db,user,url.searchParams.get('q')));
        if(method==='GET'&&route.endsWith('/recent'))return reply(res,200,recentFaktur(db,user));
        if(method==='POST'&&route.endsWith('/print')){const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));if(!current)return reply(res,401,{error:'authentication_required'});return reply(res,200,requestPrint(db,current,input));}
        return reply(res,405,{error:'method_not_allowed'});
      }

      if(route.startsWith('/api/pos/')){
        if(!user.permissions.includes('pos.sell'))return reply(res,403,{error:'forbidden'});
        if(method==='GET'&&route==='/api/pos/shift')return reply(res,200,shiftStatus(db,user));
        if(method==='GET'&&route==='/api/pos/scan')return reply(res,200,scanProduct(db,user,url.searchParams.get('barcode'),url.searchParams.get('holdId')));
        if(method==='GET'&&route==='/api/pos/holds')return reply(res,200,holdList(db,user));
        if(method==='GET'&&route==='/api/pos/holds/resume')return reply(res,200,resumeHold(db,user,url.searchParams.get('id')));
        const op={'/api/pos/holds/save':saveHold,'/api/pos/holds/cancel':(db,a,i)=>cancelHold(db,a,i?.id),'/api/pos/shift/open':openShift,'/api/pos/shift/close':closeShift,'/api/pos/checkout':checkout}[route];
        if(method==='POST'&&op){const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));if(!current)return reply(res,401,{error:'authentication_required'});return reply(res,200,op(db,current,input));}
        return reply(res,405,{error:'method_not_allowed'});
      }

      if(route.startsWith('/api/purchase/')){
        if(!canPurchase(user))return reply(res,403,{error:'forbidden'});
        if(method==='GET'&&route==='/api/purchase/suppliers')return reply(res,200,suppliers(db,user,url.searchParams.get('q')??''));
        if(method==='GET'&&route==='/api/purchase/history')return reply(res,200,purchaseHistory(db,user,url.searchParams.get('q')??''));
        if(method==='GET'&&route==='/api/purchase/detail')return reply(res,200,purchaseDetail(db,user,url.searchParams.get('id')));
        if(method==='POST'&&['/api/purchase/suppliers','/api/purchase/receive'].includes(route)){
          const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));
          if(!current)return reply(res,401,{error:'authentication_required'});
          return reply(res,201,(route.endsWith('/suppliers')?createSupplier:createPurchase)(db,current,input));
        }
        return reply(res,405,{error:'method_not_allowed'});
      }

      if(route==='/api/inventory/barcode'&&method==='POST'){
        if(!user.permissions.includes('barcode.manage'))return reply(res,403,{error:'forbidden'});
        const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));
        if(!current)return reply(res,401,{error:'authentication_required'});
        return reply(res,200,assignBarcode(db,current,input));
      }

      if(route==='/api/inventory/scan'&&method==='GET')return reply(res,200,lookupBarcode(db,user,url.searchParams.get('barcode')));

      if(route.startsWith('/api/inventory/admin/')){
        if(!canManageInventory(user))return reply(res,403,{error:'forbidden'});
        if(method==='GET'&&route.endsWith('/archives'))return reply(res,200,archives(db,user));
        if(method==='GET'&&route.endsWith('/history'))return reply(res,200,history(db,user));
        if(method==='POST'){
          const operation={'/api/inventory/admin/product':editProduct,'/api/inventory/admin/variant':editVariant,'/api/inventory/admin/stock':correctStock,'/api/inventory/admin/archive':setArchive,'/api/inventory/admin/restore-barcode':restoreBarcode}[route];
          if(operation){const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));if(!current)return reply(res,401,{error:'authentication_required'});return reply(res,200,operation(db,current,input));}
        }
        return reply(res,405,{error:'method_not_allowed'});
      }

      if(route.startsWith('/api/inventory')){
        if(method==='GET'&&route==='/api/inventory')return reply(res,200,catalog(db,user,url.searchParams.get('q')??''));
        if(method==='POST'&&['/api/inventory/products','/api/inventory/variants','/api/inventory/receive'].includes(route)){
          if(!user.permissions.includes('inventory.write'))return reply(res,403,{error:'forbidden'});
          const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));
          if(!current)return reply(res,401,{error:'authentication_required'});
          const operation=route.endsWith('/products')?createProduct:route.endsWith('/variants')?createVariant:receiveStock;
          return reply(res,201,operation(db,current,input));
        }
        return reply(res,405,{error:'method_not_allowed'});
      }

      if(route==='/api/profile/avatar'){
        const id=url.searchParams.get('id');
        if(method==='GET'){
          const photo=getAvatar(db,user,id);
          res.writeHead(200,{'Content-Type':'image/png','Content-Length':photo.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin'});
          res.end(photo);
          return;
        }
        if(method==='POST'||method==='DELETE'){
          if(!canManageAvatar(user))return reply(res,403,{error:'forbidden'});
          const pixels=method==='POST'?await readAvatarPixels(req):null;
          const current=session(db,sessionToken(req),clientDevice(req));
          if(!current)return reply(res,401,{error:'authentication_required'});
          return reply(res,200,changeAvatar(db,current,id,pixels));
        }
        return reply(res,405,{error:'method_not_allowed'});
      }

      if(method==='GET'&&route==='/api/auth/me'){
        if(!user.permissions.includes('profile.self.read'))return reply(res,403,{error:'forbidden'});
        const {session_id,...profile}=user;
        return reply(res,200,profile);
      }

      if(method==='POST'&&route==='/api/auth/logout'){
        logout(db,user);
        return reply(res,200,{status:'logged_out'},{'Set-Cookie':setCookie('',0,isSecure)});
      }

      if(method==='GET'&&route==='/api/owner/staff')return reply(res,200,{staff:staffList(db,user,url.searchParams.get('archive')==='1')});
      if(method==='POST'&&route==='/api/owner/staff'){
        if(!canManageStaff(user))return reply(res,403,{error:'forbidden'});
        const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));
        if(!current)return reply(res,401,{error:'authentication_required'});
        return reply(res,201,createStaff(db,current,input));
      }
      if(method==='POST'&&route==='/api/owner/staff/archive'){
        if(user.role_id!=='SUPERADMIN')return reply(res,403,{error:'forbidden'});
        const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));
        if(!current)return reply(res,401,{error:'authentication_required'});
        return reply(res,200,archiveStaff(db,current,input));
      }
      if(method==='POST'&&route==='/api/owner/staff/status'){
        if(!canManageStaff(user))return reply(res,403,{error:'forbidden'});
        const input=await body(req),current=session(db,sessionToken(req),clientDevice(req));
        if(!current)return reply(res,401,{error:'authentication_required'});
        return reply(res,200,setStaffActive(db,current,input));
      }

      if(method==='GET'&&['/api/owner/empty-stock','/api/owner/report','/api/owner/report.pdf'].includes(route)){
        if(!['ADMIN','SUPERADMIN'].includes(user.role_id)||!user.permissions.includes('owner.dashboard.read'))return reply(res,403,{error:'forbidden'});
        if(route==='/api/owner/empty-stock')return reply(res,200,emptyStock(db,Number(url.searchParams.get('page')||1)));
        const data=report(db,url.searchParams.get('period')||'day',url.searchParams.get('date'));
        if(route==='/api/owner/report')return reply(res,200,data);
        const pdf=reportPdf(data);
        res.writeHead(200,{'Content-Type':'application/pdf','Content-Disposition':'attachment; filename="Cahaya_Boutique_'+data.range.period+'_'+data.range.start+'.pdf"','Content-Length':pdf.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});
        res.end(pdf);
        return;
      }

      if(method==='GET'&&route==='/api/owner/status'){
        if(!['ADMIN','SUPERADMIN'].includes(user.role_id)||!user.permissions.includes('owner.dashboard.read'))return reply(res,403,{error:'forbidden'});
        return reply(res,200,{...ownerStatus(db,Number(url.searchParams.get('page')||1)),cloud:sync?.stats()??null});
      }

      if(method==='GET'&&route==='/api/developer/status'){
        if(!user.permissions.includes('system.health.read'))return reply(res,403,{error:'forbidden'});
        return reply(res,200,{...developerStatus(db),backupImplemented:!!backups,cloudSyncImplemented:!!sync,cloud:sync?.stats()??null});
      }

      if(method==='GET'&&route==='/api/developer/health'){
        if(!user.permissions.includes('system.health.read'))return reply(res,403,{error:'forbidden'});
        return reply(res,200,{database:db.prepare('PRAGMA quick_check').get().quick_check,sqlite:db.prepare('SELECT sqlite_version() AS v').get().v});
      }

      return reply(res,405,{error:'method_not_allowed'});
    }catch(e){
      if(!res.headersSent)reply(res,e.status??500,{error:e.status?e.message:'internal_error'});
      else res.end();
    }
  });

  server.requestTimeout=15000;
  server.headersTimeout=10000;
  return server;
}
