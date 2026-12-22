import {randomUUID} from 'node:crypto';
const fail=(status,message)=>Object.assign(Error(message),{status});
const str=(v,label,max=100)=>{if(typeof v!=='string'||!v.trim()||v.trim().length>max)throw fail(400,label+' tidak valid.');return v.trim();};
const canRecord=a=>['KASIR','ADMIN','SUPERADMIN'].includes(a?.role_id)&&a.permissions?.includes('cash.drawer.record')&&a.permissions?.includes('pos.sell');
const canRead=a=>['ADMIN','SUPERADMIN'].includes(a?.role_id)&&a.permissions?.includes('cash.drawer.read');
function permit(a){if(!canRead(a)&&!canRecord(a))throw fail(403,'forbidden');}
function tx(db,fn){db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}}
export function drawerSummary(db,id){return db.prepare('SELECT cash_in,cash_out,deposits FROM cash_drawer_totals WHERE shift_id=?').get(id)??{cash_in:0,cash_out:0,deposits:0};}
export function recordCash(db,a,input){
 if(!canRecord(a))throw fail(403,'forbidden');
 const requestId=str(input?.requestId,'ID permintaan'),shiftId=str(input?.shiftId,'Shift'),reason=str(input?.reason,'Alasan',200),kind=input?.kind,amount=input?.amount;
 if(!['IN','OUT','DEPOSIT'].includes(kind)||!Number.isSafeInteger(amount)||amount<1||amount>1000000000)throw fail(400,'Jenis atau nominal kas tidak valid.');
 return tx(db,()=>{
  const old=db.prepare('SELECT * FROM cash_drawer_movements WHERE request_id=?').get(requestId);
  if(old){if(old.actor_id!==a.id||old.shift_id!==shiftId||old.kind!==kind||old.amount!==amount||old.reason!==reason)throw fail(409,'ID permintaan sudah digunakan.');return old;}
  const sh=db.prepare('SELECT * FROM cash_drawer_balances WHERE id=? AND cashier_id=? AND closed_at IS NULL').get(shiftId,a.id);
  if(!sh)throw fail(409,'Hanya dapat mencatat kas pada shift aktif milik sendiri.');
  const expected=sh.drawer_expected+(kind==='IN'?amount:-amount);
  if(!Number.isSafeInteger(expected)||expected<0)throw fail(409,'Saldo kas seharusnya tidak cukup.');
  const id=randomUUID(),at=new Date().toISOString();
  db.prepare('INSERT INTO cash_drawer_movements VALUES(?,?,?,?,?,?,?,?)').run(id,requestId,shiftId,a.id,kind,amount,reason,at);
  const result=db.prepare('SELECT * FROM cash_drawer_movements WHERE id=?').get(id);
  db.prepare('INSERT INTO audit_logs(id,actor_user_id,actor_role,action,entity_type,entity_id,before_json,after_json,reason,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)').run(randomUUID(),a.id,a.role_id,'pos.drawer.recorded','cash_drawer_movement',id,JSON.stringify({expected_cash:sh.drawer_expected}),JSON.stringify({...result,expected_cash:expected}),reason,at);
  db.prepare('INSERT INTO sync_queue(event_id,idempotency_key,aggregate_type,aggregate_id,operation,version,payload_json,created_at) VALUES(?,?,?,?,?,?,?,?)').run(randomUUID(),'cash_drawer_movement:'+id+':1','cash_drawer_movement',id,'create',1,JSON.stringify(result),at);
  return result;
 });
}
export function drawerShifts(db,a,page=1){permit(a);
 const all=Number(canRead(a)),filter=' WHERE (?=1 OR sh.cashier_id=?)',args=[all,a.id],total=db.prepare('SELECT count(*) AS n FROM cash_shifts sh'+filter).get(...args).n;
 const pages=Math.max(1,Math.ceil(total/30));page=Math.max(1,Math.min(pages,Number.isSafeInteger(page)?page:1));
 const rows=db.prepare('SELECT sh.*,coalesce(up.full_name,u.username) AS cashier FROM cash_drawer_balances sh JOIN users u ON u.id=sh.cashier_id LEFT JOIN user_profiles up ON up.user_id=u.id'+filter+' ORDER BY sh.closed_at IS NOT NULL,sh.opened_at DESC,sh.id LIMIT 30 OFFSET ?').all(...args,(page-1)*30);
 const active=db.prepare('SELECT count(*) AS shifts,coalesce(sum(drawer_expected),0) AS expected FROM cash_drawer_balances sh'+filter+' AND sh.closed_at IS NULL').get(...args);
 return {rows,page,pages,total,active};
}
export function drawerDetail(db,a,id,page=1){permit(a);id=str(id,'Shift');
 const sh=db.prepare('SELECT sh.*,coalesce(up.full_name,u.username) AS cashier FROM cash_drawer_balances sh JOIN users u ON u.id=sh.cashier_id LEFT JOIN user_profiles up ON up.user_id=u.id WHERE sh.id=? AND (?=1 OR sh.cashier_id=?)').get(id,Number(canRead(a)),a.id);
 if(!sh)throw fail(404,'Shift tidak ditemukan.');
 const total=db.prepare('SELECT count(*) AS n FROM cash_drawer_movements WHERE shift_id=?').get(id).n,pages=Math.max(1,Math.ceil(total/50));page=Math.max(1,Math.min(pages,Number.isSafeInteger(page)?page:1));
 const rows=db.prepare('SELECT id,kind,amount,reason,created_at FROM cash_drawer_movements WHERE shift_id=? ORDER BY created_at DESC,id DESC LIMIT 50 OFFSET ?').all(id,(page-1)*50);
 return {shift:sh,rows,total,page,pages};
}
export function drawerPeriod(db,from,to){
 const result=db.prepare("SELECT coalesce(sum(CASE WHEN kind='IN' THEN amount ELSE 0 END),0) AS cash_in,coalesce(sum(CASE WHEN kind='OUT' THEN amount ELSE 0 END),0) AS cash_out,coalesce(sum(CASE WHEN kind='DEPOSIT' THEN amount ELSE 0 END),0) AS deposits FROM cash_drawer_movements WHERE created_at>=? AND created_at<?").get(from,to);
 const closed=db.prepare('SELECT count(*) AS closed,coalesce(sum(CASE WHEN counted_cash<expected_cash THEN expected_cash-counted_cash ELSE 0 END),0) AS shortage,coalesce(sum(CASE WHEN counted_cash>expected_cash THEN counted_cash-expected_cash ELSE 0 END),0) AS overage FROM cash_shifts WHERE closed_at>=? AND closed_at<?').get(from,to);
 return {...result,...closed};
}
