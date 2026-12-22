import {randomUUID} from 'node:crypto';
import {deflateSync,crc32} from 'node:zlib';
const side=192, stride=side*4, bytes=side*stride;
const fail=(status,message)=>Object.assign(Error(message),{status});
export function canManageAvatar(actor){return ['ADMIN','SUPERADMIN'].includes(actor?.role_id)&&actor.permissions?.includes('owner.staff.manage');}
function staff(db,id){if(typeof id!=='string'||id.length>100)throw fail(400,'ID karyawan tidak valid.');const row=db.prepare("SELECT u.id,p.avatar_type FROM users u JOIN user_profiles p ON p.user_id=u.id WHERE u.id=? AND u.role_id IN ('KASIR','STOKER')").get(id);if(!row)throw fail(404,'Akun karyawan tidak ditemukan.');return row;}
export async function readAvatarPixels(req){
 if(req.headers['content-type']!=='application/octet-stream')throw fail(415,'Format unggahan tidak valid.');
 const parts=[];let size=0;
 for await(const chunk of req){size+=chunk.length;if(size>bytes)throw fail(413,'Foto melebihi ukuran yang diizinkan.');parts.push(chunk);}
 if(size!==bytes)throw fail(400,'Ukuran data foto tidak valid.');
 return Buffer.concat(parts);
}
function chunk(name,data){
 const kind=Buffer.from(name), length=Buffer.alloc(4), crc=Buffer.alloc(4);
 length.writeUInt32BE(data.length);crc.writeUInt32BE(crc32(Buffer.concat([kind,data])));
 return Buffer.concat([length,kind,data,crc]);
}
function encode(pixels){
 if(!Buffer.isBuffer(pixels)||pixels.length!==bytes)throw fail(400,'Data foto tidak valid.');
 const ihdr=Buffer.alloc(13);ihdr.writeUInt32BE(side);ihdr.writeUInt32BE(side,4);ihdr[8]=8;ihdr[9]=6;
 const scan=Buffer.alloc(side*(stride+1));
 for(let y=0;y<side;y++)pixels.copy(scan,y*(stride+1)+1,y*stride,(y+1)*stride);
 return Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',ihdr),chunk('IDAT',deflateSync(scan)),chunk('IEND',Buffer.alloc(0))]);
}
export function getAvatar(db,actor,id){
 if(!actor||!(canManageAvatar(actor)||(actor.id===id&&actor.permissions?.includes('profile.self.read'))))throw fail(403,'forbidden');
 staff(db,id);
 if(actor.role_id!=='SUPERADMIN'&&db.prepare('SELECT 1 FROM archived_accounts WHERE user_id=?').get(id))throw fail(404,'Akun tidak ditemukan.');
 const photo=db.prepare('SELECT png FROM staff_avatars WHERE user_id=?').get(id);
 if(!photo)throw fail(404,'Foto pribadi belum tersedia.');
 return Buffer.from(photo.png);
}
export function changeAvatar(db,actor,id,pixels){
 if(!canManageAvatar(actor))throw fail(403,'forbidden');
 const image=pixels===null?null:encode(pixels), stamp=new Date().toISOString();
 db.exec('BEGIN IMMEDIATE');
 try{
  const row=staff(db,id);
  if(db.prepare('SELECT 1 FROM archived_accounts WHERE user_id=?').get(id))throw fail(404,'Pulihkan akun sebelum mengubah foto.');
  if(image)db.prepare('INSERT INTO staff_avatars(user_id,png,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET png=excluded.png,updated_at=excluded.updated_at').run(id,image,stamp);
  else db.prepare('DELETE FROM staff_avatars WHERE user_id=?').run(id);
  const type=image?'personal':'builtin';
  db.prepare('UPDATE user_profiles SET avatar_type=?,avatar_path=NULL,updated_at=? WHERE user_id=?').run(type,stamp,id);
  db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,before_json,after_json,created_at) VALUES(?,?,?,?,?,?,?,?,?)').run(randomUUID(),actor.id,actor.role_id,image?'staff.avatar.saved':'staff.avatar.removed','user',id,JSON.stringify({avatar_type:row.avatar_type}),JSON.stringify({avatar_type:type}),stamp);
  db.exec('COMMIT');return {id,avatar_type:type};
 }catch(e){db.exec('ROLLBACK');throw e;}
}
