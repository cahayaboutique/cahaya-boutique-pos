import {randomUUID} from 'node:crypto';
import {hashStaffPassword,hashPassword,minimumPasswordLength} from './auth.mjs';
const roleList=actor=>actor.role_id==='SUPERADMIN'?['ADMIN','KASIR','STOKER']:['KASIR','STOKER'];const now=()=>new Date().toISOString();
const fail=(status,message)=>Object.assign(Error(message),{status});
export function canManageStaff(actor){return ['ADMIN','SUPERADMIN'].includes(actor?.role_id)&&actor.permissions?.includes('owner.staff.manage');}
function permitted(actor){if(!canManageStaff(actor))throw fail(403,'forbidden');}
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
function audit(db,actor,action,id,before,after){db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(randomUUID(),actor.id,actor.role_id,action,'user',id,before===null?null:JSON.stringify(before),JSON.stringify(after),now());}
export function staffList(db,actor,archived=false){
 permitted(actor);if(archived&&actor.role_id!=='SUPERADMIN')throw fail(403,'forbidden');
 return db.prepare("SELECT u.id,u.username,u.role_id,u.active,u.created_at,p.full_name,p.avatar_style,p.avatar_type,a.archived_at,(SELECT COUNT(*) FROM user_sessions s WHERE s.user_id=u.id AND s.revoked_at IS NULL AND s.expires_at>?) AS active_sessions FROM users u LEFT JOIN user_profiles p ON p.user_id=u.id LEFT JOIN archived_accounts a ON a.user_id=u.id WHERE (u.role_id IN ('KASIR','STOKER') OR (u.role_id='ADMIN' AND ?=1)) AND ((?=1 AND a.user_id IS NOT NULL) OR (?=0 AND a.user_id IS NULL)) ORDER BY u.role_id,u.username").all(now(),actor.role_id==='SUPERADMIN'?1:0,archived?1:0,archived?1:0);
}
export function createStaff(db,actor,input){
 permitted(actor);
 const {username,fullName,password,role,avatarStyle='neutral'}=input??{};
 if(!roleList(actor).includes(role))throw fail(400,'Role tidak tersedia untuk akun Anda.');
 if(typeof username!=='string'||! /^[A-Za-z0-9._-]{3,64}$/.test(username))throw fail(400,'Username: 3-64 huruf ASCII, angka, titik, garis bawah atau strip.');
 if(typeof fullName!=='string'||!fullName.trim()||fullName.trim().length>120)throw fail(400,'Nama lengkap wajib, maksimal 120 karakter.');
 if(!['neutral','pria','hijab'].includes(avatarStyle))throw fail(400,'Pilihan avatar tidak valid.');
 const minimum=minimumPasswordLength;
 if(typeof password!=='string'||password.length<minimum||Buffer.byteLength(password)>128)throw fail(400,'Kata sandi minimal '+minimum+' karakter dan maksimal 128 byte.');
 const hash=(role==='ADMIN'?hashPassword:hashStaffPassword)(password), id=randomUUID(), stamp=now(), name=username.toLowerCase();
 return tx(db,()=>{
  if(db.prepare('SELECT 1 FROM users WHERE username=? COLLATE NOCASE').get(name))throw fail(409,'Username sudah digunakan.');
  db.prepare('INSERT INTO users(id,username,password_hash,role_id,created_at,updated_at) VALUES (?,?,?,?,?,?)').run(id,name,hash,role,stamp,stamp);
  db.prepare('INSERT INTO user_profiles(user_id,full_name,avatar_style,updated_at) VALUES (?,?,?,?)').run(id,fullName.trim(),avatarStyle,stamp);
  const result={id,username:name,role_id:role,active:1,full_name:fullName.trim(),avatar_style:avatarStyle};
  audit(db,actor,'staff.created',id,null,result);
  return result;
 });
}
export function setStaffActive(db,actor,input){
 permitted(actor);
 const {id,active}=input??{};
 if(typeof id!=='string'||id.length>100||typeof active!=='boolean')throw fail(400,'Data status tidak valid.');
 return tx(db,()=>{
  const current=db.prepare("SELECT id,username,role_id,active FROM users WHERE id=? AND NOT EXISTS (SELECT 1 FROM archived_accounts a WHERE a.user_id=users.id) AND (role_id IN ('KASIR','STOKER') OR (role_id='ADMIN' AND ?=1))").get(id,actor.role_id==='SUPERADMIN'?1:0);
  if(!current)throw fail(404,'Akun karyawan tidak ditemukan.');
  const flag=active?1:0;
  if(current.active!==flag){
   const stamp=now();
   db.prepare('UPDATE users SET active=?,updated_at=? WHERE id=?').run(flag,stamp,id);
   if(!active)db.prepare('UPDATE user_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').run(stamp,id);
   audit(db,actor,'staff.status',id,{active:current.active},{active:flag});
  }
  return {id,username:current.username,role_id:current.role_id,active:flag};
 });
}

export function archiveStaff(db,actor,input){
 permitted(actor);if(actor.role_id!=='SUPERADMIN')throw fail(403,'forbidden');
 const {id,archived}=input??{};
 if(typeof id!=='string'||id.length>100||typeof archived!=='boolean')throw fail(400,'Data pengarsipan tidak valid.');
 return tx(db,()=>{
  const account=db.prepare("SELECT u.id,u.username,u.role_id,u.active,a.archived_at FROM users u LEFT JOIN archived_accounts a ON a.user_id=u.id WHERE u.id=? AND u.role_id IN ('ADMIN','KASIR','STOKER')").get(id);
  if(!account)throw fail(404,'Akun tidak ditemukan atau dilindungi.');
  const stamp=now(),already=Boolean(account.archived_at);
  if(already===archived)return {id,archived,active:account.active};
  if(archived){
   db.prepare('UPDATE users SET active=0,updated_at=? WHERE id=?').run(stamp,id);
   db.prepare('UPDATE user_sessions SET revoked_at=? WHERE user_id=? AND revoked_at IS NULL').run(stamp,id);
   db.prepare('INSERT INTO archived_accounts VALUES(?,?,?)').run(id,stamp,actor.id);
  }else{
   db.prepare('DELETE FROM archived_accounts WHERE user_id=?').run(id);
   db.prepare('UPDATE users SET active=0,updated_at=? WHERE id=?').run(stamp,id);
  }
  audit(db,actor,archived?'staff.archived':'staff.restored',id,{active:account.active,archived:already},{active:0,archived});
  return {id,archived,active:0};
 });
}
