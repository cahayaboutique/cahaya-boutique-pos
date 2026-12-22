import {identifyLoginDevice,sessionDeviceAllowed} from './devices.mjs';
import {randomBytes,randomUUID,scryptSync,timingSafeEqual,createHash} from 'node:crypto';
const opts={N:32768,r:8,p:3,maxmem:64*1024*1024};
const tokenHash=t=>createHash('sha256').update(t).digest('hex');
const now=()=>new Date().toISOString();
export const sessionSeconds=8*60*60;
export const minimumPasswordLength=process.env.NODE_ENV==='production'?15:5;
export function hashPassword(password){return hashWithMinimum(password,minimumPasswordLength);}
export function hashStaffPassword(password){return hashWithMinimum(password,minimumPasswordLength);}
function hashWithMinimum(password,minimum){
 if(typeof password!=='string'||password.length<minimum||Buffer.byteLength(password)>128) throw Error('Password must be at least '+minimum+' characters and no more than 128 UTF-8 bytes');
 const salt=randomBytes(16);
 return 'scrypt-v1$'+salt.toString('hex')+'$'+scryptSync(password,salt,32,opts).toString('hex');
}
export function verifyPassword(password,encoded){
 if(typeof password!=='string'||Buffer.byteLength(password)>128||typeof encoded!=='string'||!/^scrypt-v1\$[0-9a-f]{32}\$[0-9a-f]{64}$/.test(encoded)) return false;
 const [,salt,digest]=encoded.split('$');
 return timingSafeEqual(Buffer.from(digest,'hex'),scryptSync(password,Buffer.from(salt,'hex'),32,opts));
}
const dummy=hashPassword(randomBytes(32).toString('hex'));
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r;}catch(e){db.exec('ROLLBACK');throw e;}}
function audit(db,user,action,id){db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,created_at) VALUES (?,?,?,?,?,?,?)').run(randomUUID(),user.id,user.role_id,action,'user',id,now());}
export function createBootstrap(db,{username,fullName,password,role}){
 if(!['SUPERADMIN','ADMIN'].includes(role))throw Error('Bootstrap role must be SUPERADMIN or ADMIN');
 if(typeof username!=='string'||! /^[A-Za-z0-9._-]{3,64}$/.test(username))throw Error('Username: 3-64 ASCII letters, numbers, dots, dashes or underscores');
 if(typeof fullName!=='string'||!fullName.trim()||fullName.length>120)throw Error('Full name required (up to 120 characters)');
 const hash=hashPassword(password),id=randomUUID(),stamp=now(),name=username.toLowerCase();
 return tx(db,()=>{
   if(db.prepare('SELECT 1 FROM users WHERE role_id=?').get(role))throw Error('Role already has an account; bootstrap refused');
   db.prepare('INSERT INTO users(id,username,password_hash,role_id,created_at,updated_at) VALUES (?,?,?,?,?,?)').run(id,name,hash,role,stamp,stamp);
   db.prepare('INSERT INTO user_profiles(user_id,full_name,updated_at) VALUES (?,?,?)').run(id,fullName.trim(),stamp);
   audit(db,{id,role_id:role},'bootstrap.created',id);
   return {id,username:name,role};
 });
}
export function login(db,username,password,deviceOptions={}){
 if(typeof username!=='string'||username.length>100||typeof password!=='string'||Buffer.byteLength(password)>128)return null;
 const user=db.prepare('SELECT id,username,password_hash,role_id,active FROM users WHERE username=? COLLATE NOCASE AND NOT EXISTS (SELECT 1 FROM archived_accounts a WHERE a.user_id=users.id)').get(username);
 const valid=verifyPassword(password,user?.password_hash??dummy);
 if(!user||!valid||!user.active)return null;
 const token=randomBytes(32).toString('hex'), id=randomUUID(), created=now(), expires=new Date(Date.now()+sessionSeconds*1000).toISOString();
 return tx(db,()=>{
   const info=identifyLoginDevice(db,user,deviceOptions);
   if(info.blocked)return {blocked:info.blocked,deviceToken:info.deviceToken};
   db.prepare('INSERT INTO user_sessions(id,user_id,device_id,token_hash,created_at,expires_at) VALUES(?,?,?,?,?,?)').run(id,user.id,info.device?.id??null,tokenHash(token),created,expires);
   audit(db,user,'session.login',user.id);
   return {token,deviceToken:info.deviceToken};
 });
}
export function session(db,token,deviceToken=null){
 if(typeof token!=='string'||! /^[0-9a-f]{64}$/.test(token))return null;
 const row=db.prepare('SELECT s.id AS session_id,s.device_id,u.id,u.username,u.role_id,p.full_name,p.avatar_style,p.avatar_type FROM user_sessions s JOIN users u ON u.id=s.user_id LEFT JOIN user_profiles p ON p.user_id=u.id WHERE s.token_hash=? AND s.revoked_at IS NULL AND s.expires_at>? AND u.active=1 AND NOT EXISTS (SELECT 1 FROM archived_accounts a WHERE a.user_id=u.id)').get(tokenHash(token),now());
 if(!row||!sessionDeviceAllowed(db,row,deviceToken))return null;
 row.permissions=row.role_id==='SUPERADMIN'?db.prepare('SELECT code AS permission_code FROM permissions ORDER BY code').all().map(r=>r.permission_code):db.prepare('SELECT permission_code FROM role_permissions WHERE role_id=? ORDER BY permission_code').all(row.role_id).map(r=>r.permission_code);
 return row;
}
export function logout(db,user){tx(db,()=>{db.prepare('UPDATE user_sessions SET revoked_at=? WHERE id=? AND revoked_at IS NULL').run(now(),user.session_id);audit(db,user,'session.logout',user.id);});}
