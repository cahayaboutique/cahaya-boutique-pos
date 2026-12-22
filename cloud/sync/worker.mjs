import {validateEvent,digest,validSource,maxBytes} from './protocol.mjs';
const response=(status,data)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
async function authorized(req,env){
 const key=env.CB_SYNC_TOKEN,provided=req.headers.get('Authorization')??'';
 if(typeof key!=='string'||! /^[a-f0-9]{64}$/i.test(key)||provided.length!==71)return false;
 const [a,b]=await Promise.all([digest('Bearer '+key),digest(provided)]);let diff=0;for(let i=0;i<a.length;i++)diff|=a.charCodeAt(i)^b.charCodeAt(i);return diff===0;
}
async function limited(req){
 if(!req.body)throw Error('invalid_body');let size=0;const chunks=[],reader=req.body.getReader();
 try{while(true){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>maxBytes){await reader.cancel();throw Error('too_large');}chunks.push(value);}}finally{reader.releaseLock();}
 const data=new Uint8Array(size);let offset=0;for(const chunk of chunks){data.set(chunk,offset);offset+=chunk.length;}return new TextDecoder('utf-8',{fatal:true}).decode(data);
}
export async function handle(req,env){
 try{
  const url=new URL(req.url);
  if(url.pathname!=='/v1/events'||req.method!=='POST')return response(404,{error:'not_found'});
  if(!await authorized(req,env)||!validSource(env.CB_SOURCE))return response(401,{error:'unauthorized'});
  if(req.headers.get('Content-Type')?.split(';')[0]!=='application/json')return response(415,{error:'content_type'});
  let e;try{e=validateEvent(JSON.parse(await limited(req)));}catch{return response(400,{error:'invalid_event'});}
  if(e.source!==env.CB_SOURCE)return response(403,{error:'source_denied'});
  const json=JSON.stringify(e),sha=await digest(json);
  // The two unique constraints make a repeated delivery safe. Conflicting keys are never overwritten.
  await env.DB.prepare('INSERT INTO replicated_events(source,event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,event_json,sha256,created_at,received_at) VALUES(?,?,?,?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING').bind(e.source,e.event_id,e.idempotency_key,e.aggregate_type,e.aggregate_id,e.operation,e.version,json,sha,e.created_at,new Date().toISOString()).run();
  const saved=await env.DB.prepare('SELECT event_id,idempotency_key,sha256 FROM replicated_events WHERE source=? AND event_id=?').bind(e.source,e.event_id).first();
  if(!saved||saved.idempotency_key!==e.idempotency_key||saved.sha256!==sha)return response(409,{error:'event_conflict'});
  return response(200,{ok:true,source:e.source,event_id:e.event_id,idempotency_key:e.idempotency_key,sha256:sha});
 }catch{return response(503,{error:'storage_unavailable'});}
}
export default {fetch:handle};
