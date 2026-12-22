import {randomUUID} from 'node:crypto';
import {envelope,digest,validSource,maxBytes} from '../../cloud/sync/protocol.mjs';
const fail=(status,message)=>Object.assign(Error(message),{status});
export function cloudConfig(env=process.env){
 if(env.CB_SYNC_ENABLED!=='1')return {enabled:false,reason:'Belum dikonfigurasi'};
 try{
  if(env.NODE_ENV==='production')throw Error();
  const url=new URL(env.CB_SYNC_URL);
  if(url.protocol!=='https:'||url.username||url.password||url.search||url.hash||url.pathname!=='/v1/events'||!validSource(env.CB_SYNC_SOURCE)||! /^[a-f0-9]{64}$/i.test(env.CB_SYNC_TOKEN??''))throw Error();
  return {enabled:true,url:url.href,source:env.CB_SYNC_SOURCE,token:env.CB_SYNC_TOKEN};
 }catch{return {enabled:false,reason:'Konfigurasi cloud tidak valid'};}
}
const now=()=>new Date().toISOString();
const permit=a=>{if(a?.role_id!=='SUPERADMIN'||!a.permissions?.includes('system.health.read'))throw fail(403,'forbidden');};
const permanent=new Set(['event_conflict','event_invalid','invalid_event','auth_failed','payload_invalid','too_large','endpoint_error']);
function retryDelay(n){return Math.min(900000,15000*2**Math.min(6,Math.max(0,n-1)));}
export function syncService(db,{config=cloudConfig(),fetcher=fetch,clock=Date.now,timeout=8000}={}){
 let job=null,stopping=false,controller=null;
 const binding=config.enabled?JSON.stringify({source:config.source,url:config.url}):null;
 if(config.enabled){
  const old=db.prepare("SELECT after_json FROM audit_logs WHERE action='system.sync.destination' ORDER BY created_at DESC,id DESC LIMIT 1").get();
  if(old&&old.after_json!==binding||!old&&db.prepare("SELECT 1 FROM sync_queue WHERE attempt_count>0 OR status IN ('sending','acked') LIMIT 1").get())config={enabled:false,reason:'Tujuan sinkronisasi berubah atau riwayat tidak dikenal. Hubungi Developer.'};
 }
 function bindDestination(){
  if(!db.prepare("SELECT 1 FROM audit_logs WHERE action='system.sync.destination' LIMIT 1").get())db.prepare('INSERT INTO audit_logs(id,action,entity_type,after_json,created_at) VALUES(?,?,?,?,?)').run(randomUUID(),'system.sync.destination','cloud',binding,new Date(clock()).toISOString());
 }
 // A lost acknowledgment is ambiguous: send the exact same event again.
 if(config.enabled)db.prepare("UPDATE sync_queue SET status='error',next_attempt_at=?,last_error='interrupted' WHERE status='sending'").run(new Date(clock()).toISOString());
 function stats(){
  const counts={pending:0,sending:0,error:0,acked:0};for(const row of db.prepare('SELECT status,count(*) n FROM sync_queue GROUP BY status').all())counts[row.status]=row.n;
  const last=db.prepare("SELECT max(acked_at) at FROM sync_queue WHERE status='acked'").get().at;
  const head=db.prepare("SELECT status,last_error,next_attempt_at FROM sync_queue WHERE status<>'acked' ORDER BY rowid LIMIT 1").get();
  return {enabled:!!config.enabled,reason:config.reason??null,counts,lastAck:last??null,running:!!job,state:!config.enabled?'disabled':job?'sending':head?.status==='error'?'error':head?'pending':last?'synced':'unverified',blocked:head?.status==='error'&&permanent.has(head.last_error),nextAttempt:head?.next_attempt_at??null};
 }
 async function send(row){
  let code='network_error';
  try{
   const e=envelope(row,config.source),body=JSON.stringify(e);
   if(Buffer.byteLength(body)>maxBytes)throw Error('too_large');
   const sha=await digest(body);
   if(stopping)throw Error('interrupted');
   controller=new AbortController();const timer=setTimeout(()=>controller.abort(),timeout);
   try{
    const r=await fetcher(config.url,{method:'POST',redirect:'error',headers:{Authorization:'Bearer '+config.token,'Content-Type':'application/json'},body,signal:controller.signal});
    if(r.status===409){await r.body?.cancel();throw Error('event_conflict');}
    if([401,403].includes(r.status)){await r.body?.cancel();throw Error('auth_failed');}
    if([400,413,415].includes(r.status)){await r.body?.cancel();throw Error('invalid_event');}
    if(r.status===404){await r.body?.cancel();throw Error('endpoint_error');}
    if(!r.ok){await r.body?.cancel();throw Error('remote_unavailable');}
    const reader=r.body?.getReader();if(!reader)throw Error('invalid_ack');let n=0,parts=[];
    try{for(;;){const {done,value}=await reader.read();if(done)break;n+=value.length;if(n>4096){await reader.cancel();throw Error('invalid_ack');}parts.push(Buffer.from(value));}}finally{reader.releaseLock();}
    let ack;try{ack=JSON.parse(Buffer.concat(parts).toString('utf8'));}catch{throw Error('invalid_ack');}
    if(ack.ok!==true||ack.source!==e.source||ack.event_id!==e.event_id||ack.idempotency_key!==e.idempotency_key||ack.sha256!==sha)throw Error('invalid_ack');
   }finally{clearTimeout(timer);controller=null;}
   db.prepare("UPDATE sync_queue SET status='acked',acked_at=?,last_error=NULL,next_attempt_at=NULL WHERE event_id=? AND status='sending'").run(new Date(clock()).toISOString(),row.event_id);return true;
  }catch(e){const allowed=['event_conflict','event_invalid','invalid_event','auth_failed','payload_invalid','too_large','remote_unavailable','invalid_ack','endpoint_error','interrupted'];code=allowed.includes(e.message)?e.message:stopping?'interrupted':'network_error';
   const next=permanent.has(code)?null:new Date(clock()+retryDelay(row.attempt_count+1)).toISOString();
   db.prepare("UPDATE sync_queue SET status='error',last_error=?,next_attempt_at=? WHERE event_id=? AND status='sending'").run(code,next,row.event_id);return false;
  }
 }
 async function work(){
  for(let i=0;i<10&&!stopping;i++){
   const row=db.prepare("SELECT * FROM sync_queue WHERE status<>'acked' ORDER BY rowid LIMIT 1").get();if(!row)break;
   if(row.status==='error'&&(permanent.has(row.last_error)||row.next_attempt_at&&Date.parse(row.next_attempt_at)>clock()))break;
   bindDestination();
   const claim=db.prepare("UPDATE sync_queue SET status='sending',attempt_count=attempt_count+1,next_attempt_at=NULL WHERE event_id=? AND status IN ('pending','error')").run(row.event_id);if(!claim.changes)break;
   if(!await send(row))break;
  }
 }
 function tick(){if(!config.enabled||stopping)return Promise.resolve();if(job)return job;job=work().catch(e=>console.error('Cloud sync lokal gagal:',e.code??'internal_error')).finally(()=>{job=null;});return job;}
 function list(a,page=1){permit(a);const total=db.prepare('SELECT count(*) n FROM sync_queue').get().n,pages=Math.max(1,Math.ceil(total/25));page=Math.max(1,Math.min(pages,Number.isSafeInteger(page)?page:1));const inventory=db.prepare("SELECT status,count(*) n FROM sync_queue WHERE operation='snapshot' GROUP BY status").all();return {...stats(),inventory,page,pages,total,rows:db.prepare('SELECT event_id,aggregate_type,operation,version,status,attempt_count,created_at,acked_at,next_attempt_at,last_error FROM sync_queue ORDER BY rowid DESC LIMIT 25 OFFSET ?').all((page-1)*25)};}
 function retry(a){permit(a);if(!config.enabled)throw fail(409,'Cloud belum dikonfigurasi.');if(job)return stats();const head=db.prepare("SELECT event_id,status,last_error FROM sync_queue WHERE status<>'acked' ORDER BY rowid LIMIT 1").get();if(head?.last_error==='event_conflict')throw fail(409,'Konflik data perlu diperiksa; tidak boleh ditimpa.');
  if(head?.status==='error')db.prepare("UPDATE sync_queue SET next_attempt_at=?,last_error='manual_retry' WHERE event_id=?").run(now(),head.event_id);
  void tick();return stats();
 }
 return {tick,stats,list,retry,async stop(){stopping=true;controller?.abort();await job;}};
}
