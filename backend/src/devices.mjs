import {createHash,randomUUID,randomBytes} from 'node:crypto';
const now=()=>new Date().toISOString(),fail=(status,message)=>Object.assign(Error(message),{status});
const hash=x=>createHash('sha256').update(x).digest('hex');
const valid=x=>typeof x==='string'&&/^[a-f0-9]{64}$/.test(x);
const canManage=a=>a?.role_id==='SUPERADMIN'&&a.permissions?.includes('devices.manage');
const canRead=a=>['ADMIN','SUPERADMIN'].includes(a?.role_id)&&a.permissions?.includes('devices.read');
function permit(a){if(!canRead(a))throw fail(403,'forbidden');}
function manage(a){if(!canManage(a))throw fail(403,'forbidden');}
function str(v,label,max=100){if(typeof v!=='string'||!v.trim()||v.trim().length>max)throw fail(400,label+' tidak valid.');return v.trim();}
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
function audit(db,a,action,id,data,reason=null){db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,device_id,action,entity_type,entity_id,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),a.id,a.role_id,a.device_id??null,action,'device',id,JSON.stringify(data),reason,now());}
export function enforced(db){return db.prepare('SELECT enforce FROM device_policy WHERE id=1').get().enforce===1;}
export function deviceForToken(db,token){return valid(token)?db.prepare('SELECT id,status FROM devices WHERE credential_hash=?').get(hash(token)):null;}
// Called only after valid account credentials, inside the login transaction.
export function identifyLoginDevice(db,a,{deviceToken,deviceLabel}={}){
 let d=deviceForToken(db,deviceToken),newToken=null;
 if(!d&&typeof deviceLabel==='string'&&deviceLabel.trim()){
  const label=str(deviceLabel,'Nama perangkat',80),id=randomUUID(),at=now();newToken=randomBytes(32).toString('hex');
  db.prepare("INSERT INTO devices(id,label,status,created_at,last_seen_at,credential_hash,registered_by) VALUES(?,?,'pending',?,?,?,?)").run(id,label,at,at,hash(newToken),a.id);
  d={id,status:'pending'};audit(db,{...a,device_id:id},'device.registered',id,{label,status:'pending'});
 }
 if(d&&d.status==='revoked')return {device:d,deviceToken:newToken,blocked:'device_revoked'};
 if(d)db.prepare('UPDATE devices SET last_seen_at=? WHERE id=?').run(now(),d.id);
 if(enforced(db)&&(!d||d.status!=='approved'))return {device:d,deviceToken:newToken,blocked:d?'device_pending':'device_required'};
 return {device:d,deviceToken:newToken};
}
export function sessionDeviceAllowed(db,row,token){
 if(!row.device_id)return !enforced(db);
 const d=deviceForToken(db,token);if(!d||d.id!==row.device_id||d.status==='revoked'||(enforced(db)&&d.status!=='approved'))return false;
 // Throttle writes: timestamp indicates latest verified request, not continuous presence.
 const at=now(),limit=new Date(Date.now()-60000).toISOString();
 db.prepare('UPDATE devices SET last_seen_at=? WHERE id=? AND (last_seen_at IS NULL OR last_seen_at<?)').run(at,d.id,limit);return true;
}
export function deviceList(db,a,page=1){permit(a);const isDev=Number(canManage(a)),at=now();
 const filter=" WHERE (?=1 OR EXISTS(SELECT 1 FROM users u WHERE u.id=d.registered_by AND u.role_id<>'SUPERADMIN') OR EXISTS(SELECT 1 FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.device_id=d.id AND u.role_id<>'SUPERADMIN'))";
 const total=db.prepare('SELECT count(*) AS n FROM devices d'+filter).get(isDev).n,pages=Math.max(1,Math.ceil(total/30));page=Math.max(1,Math.min(pages,Number.isSafeInteger(page)?page:1));
 const rows=db.prepare(`SELECT d.id,d.label,d.status,d.created_at,d.last_seen_at,d.approved_at,(d.credential_hash IS NOT NULL) AS registered,
 (SELECT count(*) FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.device_id=d.id AND s.revoked_at IS NULL AND s.expires_at>? AND u.active=1 AND (?=1 OR u.role_id<>'SUPERADMIN')) AS sessions
 FROM devices d`+filter+" ORDER BY CASE d.status WHEN 'pending' THEN 0 WHEN 'approved' THEN 1 ELSE 2 END,d.created_at DESC,d.id LIMIT 30 OFFSET ?").all(at,isDev,isDev,(page-1)*30);
 return {rows,total,page,pages,enforce:enforced(db),canManage:!!isDev,currentDevice:a.device_id??null,legacySessions:isDev?db.prepare('SELECT count(*) AS n FROM user_sessions WHERE device_id IS NULL AND revoked_at IS NULL AND expires_at>?').get(at).n:null};
}
export function deviceSessions(db,a,id,page=1){permit(a);id=str(id,'Perangkat');const isDev=Number(canManage(a));
 const filter=" WHERE s.device_id=? AND (?=1 OR u.role_id<>'SUPERADMIN')";
 const total=db.prepare('SELECT count(*) AS n FROM user_sessions s JOIN users u ON u.id=s.user_id'+filter).get(id,isDev).n,pages=Math.max(1,Math.ceil(total/40));page=Math.max(1,Math.min(pages,Number.isSafeInteger(page)?page:1));
 const rows=db.prepare(`SELECT s.id,u.username,u.role_id,s.created_at,s.expires_at,s.revoked_at,(s.revoked_at IS NULL AND s.expires_at>? AND u.active=1) AS active
 FROM user_sessions s JOIN users u ON u.id=s.user_id`+filter+' ORDER BY s.created_at DESC,s.id LIMIT 40 OFFSET ?').all(now(),id,isDev,(page-1)*40);
 return {rows,total,page,pages,currentSession:a.session_id??null,canManage:!!isDev};
}
export function changeDevice(db,a,input){manage(a);const id=str(input?.id,'Perangkat'),status=input?.status,reason=str(input?.reason,'Alasan',200);
 if(!['approved','revoked','pending'].includes(status))throw fail(400,'Status tidak valid.');
 return tx(db,()=>{const d=db.prepare('SELECT id,label,status,credential_hash FROM devices WHERE id=?').get(id);if(!d)throw fail(404,'Perangkat tidak ditemukan.');
 if(status==='approved'&&!d.credential_hash)throw fail(409,'Perangkat lama harus registrasi ulang melalui login browser.');
 if(a.device_id===id&&status!=='approved')throw fail(409,'Perangkat yang sedang digunakan tidak boleh dicabut atau dikembalikan ke pending.');
 if(d.status===status)return {id,status};
 const at=now();db.prepare('UPDATE devices SET status=?,approved_by=?,approved_at=? WHERE id=?').run(status,status==='approved'?a.id:null,status==='approved'?at:null,id);
 if(status!=='approved')db.prepare('UPDATE user_sessions SET revoked_at=? WHERE device_id=? AND revoked_at IS NULL').run(at,id);
 audit(db,a,'device.status',id,{before:d.status,after:status},reason);return {id,status};});
}
export function renameDevice(db,a,input){manage(a);const id=str(input?.id,'Perangkat'),label=str(input?.label,'Nama perangkat',80);
 return tx(db,()=>{const old=db.prepare('SELECT label FROM devices WHERE id=?').get(id);if(!old)throw fail(404,'Perangkat tidak ditemukan.');if(old.label!==label){db.prepare('UPDATE devices SET label=? WHERE id=?').run(label,id);audit(db,a,'device.renamed',id,{before:old.label,after:label});}return {id,label};});
}
export function revokeDeviceSession(db,a,input){manage(a);const id=str(input?.id,'Sesi'),reason=str(input?.reason,'Alasan',200);
 return tx(db,()=>{const s=db.prepare('SELECT id,device_id,revoked_at FROM user_sessions WHERE id=?').get(id);if(!s)throw fail(404,'Sesi tidak ditemukan.');if(a.session_id===id)throw fail(409,'Gunakan tombol Keluar untuk sesi sendiri.');
 if(!s.revoked_at){db.prepare('UPDATE user_sessions SET revoked_at=? WHERE id=?').run(now(),id);audit(db,a,'device.session_revoked',s.device_id??'legacy',{session_id:id},reason);}return {id,revoked:true};});
}
export function setDevicePolicy(db,a,input){manage(a);if(typeof input?.enforce!=='boolean')throw fail(400,'Mode tidak valid.');const reason=str(input?.reason,'Alasan',200);
 return tx(db,()=>{if(enforced(db)===input.enforce)return {enforce:input.enforce};
 if(input.enforce&&!db.prepare("SELECT 1 FROM devices WHERE id=? AND status='approved' AND credential_hash IS NOT NULL").get(a.device_id??''))throw fail(409,'Setujui perangkat browser yang sedang digunakan sebelum mengaktifkan aturan wajib.');
 db.prepare('UPDATE device_policy SET enforce=?,updated_at=?,updated_by=? WHERE id=1').run(Number(input.enforce),now(),a.id);
 if(input.enforce)db.prepare("UPDATE user_sessions SET revoked_at=? WHERE revoked_at IS NULL AND (device_id IS NULL OR device_id NOT IN (SELECT id FROM devices WHERE status='approved' AND credential_hash IS NOT NULL))").run(now());
 audit(db,a,'device.policy','policy',{enforce:input.enforce},reason);return {enforce:input.enforce};});
}
