const fail=(status,message)=>Object.assign(Error(message),{status});
const threshold=5;
const DAY=86400000;
const categories=['stock','return','opname','cash','sync','backup','device'];
function permit(a){if(!['SUPERADMIN','ADMIN','KASIR','STOKER'].includes(a?.role_id)||!a.permissions?.includes('notifications.read'))throw fail(403,'forbidden');}
function source(a,now){
 const mgr=['SUPERADMIN','ADMIN'].includes(a.role_id),dev=a.role_id==='SUPERADMIN'&&a.permissions.includes('system.health.read'),st=a.role_id==='STOKER',cash=a.role_id==='KASIR';
 const cutoff=new Date(now.getTime()-30*DAY).toISOString(),sql=[],args=[];
 function add(s,...params){sql.push(s);args.push(...params);}
 // Stock threshold applies to physical sellable units; held units are still physical.
 if(a.permissions.includes('inventory.read')&&(mgr||st))add(`SELECT 'stock:'||v.id id,
  printf('%d:%d:%d:%d:%d',s.quantity,
   (SELECT count(*) FROM stock_movements m WHERE m.variant_id=v.id),
   (SELECT count(*) FROM stock_corrections c WHERE c.variant_id=v.id),
   (SELECT count(*) FROM pos_sale_items t WHERE t.variant_id=v.id),
   (SELECT count(*) FROM sale_returns r JOIN sale_return_settlements rs ON rs.return_id=r.id WHERE r.variant_id=v.id OR r.replacement_id=v.id)) revision,
  'stock' category,CASE WHEN s.quantity<=0 THEN 'critical' ELSE 'warning' END severity,
  CASE WHEN s.quantity<=0 THEN 'Stok habis' ELSE 'Stok menipis' END title,
  p.name||' / '||v.color||' / '||v.size||' · '||v.sku||' · '||s.quantity||' unit' detail,
  NULL at,'inventory-manage' target,v.sku query
  FROM active_variants v JOIN active_products p ON p.id=v.product_id JOIN inventory_stock s ON s.variant_id=v.id WHERE s.quantity<=?`,threshold);
 // Return action follows existing role access. All cashiers may settle approved returns.
 const rWhere=mgr?"r.status IN ('PENDING','INSPECTED','APPROVED')":st?"r.status='PENDING'":cash?"(r.status='APPROVED' OR (r.requested_by=? AND (r.status IN ('PENDING','INSPECTED') OR (r.status IN ('REJECTED','CANCELLED','COMPLETED') AND COALESCE(rs.processed_at,r.approved_at,r.inspected_at,r.requested_at)>=?))))":'0';
 add(`SELECT 'return:'||r.id id,r.status revision,'return' category,
 CASE WHEN r.status IN ('PENDING','INSPECTED','APPROVED') THEN 'warning' ELSE 'info' END severity,
 CASE r.status WHEN 'PENDING' THEN 'Retur menunggu pemeriksaan' WHEN 'INSPECTED' THEN 'Retur menunggu persetujuan' WHEN 'APPROVED' THEN 'Retur siap diselesaikan' WHEN 'REJECTED' THEN 'Retur ditolak' WHEN 'CANCELLED' THEN 'Retur dibatalkan' ELSE 'Retur selesai' END title,
 printf('CBR%08d',r.id)||' · '||i.name||' · '||r.quantity||' unit' detail,
 COALESCE(rs.processed_at,r.approved_at,r.inspected_at,r.requested_at) at,'return-panel' target,NULL query
 FROM sale_returns r JOIN pos_sale_items i ON i.sale_id=r.sale_id AND i.variant_id=r.variant_id LEFT JOIN sale_return_settlements rs ON rs.return_id=r.id WHERE `+rWhere,...(cash?[a.id,cutoff]:[]));
 if(a.permissions.includes('opname.submit')&&(mgr||st))add(`SELECT 'opname:'||o.id id,o.state revision,'opname' category,
 CASE WHEN o.state='PENDING' THEN 'warning' ELSE 'info' END severity,
 CASE o.state WHEN 'PENDING' THEN 'Stok opname menunggu keputusan' WHEN 'APPROVED' THEN 'Stok opname disetujui' WHEN 'REJECTED' THEN 'Stok opname ditolak' ELSE 'Stok opname dibatalkan' END title,
 substr(o.id,1,8)||' · '||u.username||' · '||(SELECT count(*) FROM stock_opname_items i WHERE i.opname_id=o.id)||' varian' detail,
 COALESCE(o.decided_at,o.created_at) at,'opname-panel' target,NULL query
 FROM stock_opnames o JOIN users u ON u.id=o.created_by WHERE `+(mgr?"o.state='PENDING'":"o.created_by=? AND (o.state='PENDING' OR o.decided_at>=?)"),...(mgr?[]:[a.id,cutoff]));
 if((mgr&&a.permissions.includes('cash.drawer.read'))||(cash&&a.permissions.includes('cash.drawer.record')))add(`SELECT 'cash:'||s.id id,printf('%d:%d',s.counted_cash,s.expected_cash) revision,'cash' category,
 CASE WHEN s.counted_cash<s.expected_cash THEN 'critical' ELSE 'warning' END severity,
 CASE WHEN s.counted_cash<s.expected_cash THEN 'Kas kurang' ELSE 'Kas lebih' END title,
 COALESCE(p.full_name,u.username)||' · selisih Rp '||(s.counted_cash-s.expected_cash) detail,
 s.closed_at at,'drawer-history' target,NULL query
 FROM cash_shifts s JOIN users u ON u.id=s.cashier_id LEFT JOIN user_profiles p ON p.user_id=u.id
 WHERE s.closed_at>=? AND s.counted_cash<>s.expected_cash`+(cash?' AND s.cashier_id=?':''),cutoff,...(cash?[a.id]:[]));
 if(dev){
  add(`SELECT 'device:'||id id,created_at revision,'device' category,'warning' severity,'Perangkat menunggu persetujuan' title,
  label detail,created_at at,'device-panel' target,NULL query FROM devices WHERE status='pending' AND credential_hash IS NOT NULL`);
  add(`SELECT 'sync:'||event_id id,printf('%d:%s',attempt_count,COALESCE(next_attempt_at,'')) revision,'sync' category,'critical' severity,'Antrean sinkronisasi gagal' title,
  aggregate_type||' · percobaan '||attempt_count detail,created_at at,'dev-cloud' target,NULL query FROM sync_queue WHERE status='error'`);
  // Contract for future backup module: only show a real recorded failed backup if it is the latest outcome.
  add(`SELECT 'backup:'||id id,id revision,'backup' category,'critical' severity,'Backup gagal' title,
  'Pemeriksaan terakhir mencatat kegagalan backup.' detail,created_at at,'dev-backup' target,NULL query
  FROM audit_logs WHERE id=(SELECT id FROM audit_logs WHERE action IN ('system.backup.failed','system.backup.succeeded') ORDER BY created_at DESC,id DESC LIMIT 1) AND action='system.backup.failed'`);
 }
 return {cte:'WITH notices AS ('+sql.join(' UNION ALL ')+'), visible AS (SELECT n.*,r.read_at,CASE WHEN r.revision=n.revision THEN 1 ELSE 0 END AS is_read FROM notices n LEFT JOIN notification_reads r ON r.user_id=? AND r.notice_id=n.id)',args:[...args,a.id]};
}
function filter(input={}){const category=input.category??'all',unread=input.unread===true;if(category!=='all'&&!categories.includes(category))throw fail(400,'Kategori tidak valid.');return {where:' WHERE (?=\'all\' OR category=?) AND (?=0 OR is_read=0)',args:[category,category,Number(unread)]};}
export function notificationList(db,a,input={},now=new Date()){permit(a);const q=source(a,now),f=filter(input);
 const totals=db.prepare(q.cte+' SELECT count(*) AS total,coalesce(sum(is_read=0),0) AS unread FROM visible').get(...q.args);
 const filtered=db.prepare(q.cte+' SELECT count(*) AS n FROM visible'+f.where).get(...q.args,...f.args).n;
 const pages=Math.max(1,Math.ceil(filtered/25)),page=Math.max(1,Math.min(pages,Number.isSafeInteger(input.page)?input.page:1));
 const rows=db.prepare(q.cte+' SELECT id,revision,category,severity,title,detail,at,target,query,is_read FROM visible'+f.where+" ORDER BY is_read,CASE severity WHEN 'critical' THEN 0 WHEN 'warning' THEN 1 ELSE 2 END,at DESC,id LIMIT 25 OFFSET ?").all(...q.args,...f.args,(page-1)*25);
 return {...totals,filtered,page,pages,rows,stockThreshold:threshold,sampleAt:now.toISOString(),backupActive:false,cloudActive:false};
}
export function markNotifications(db,a,input,now=new Date()){
 permit(a);if(!Array.isArray(input?.items)||!input.items.length||input.items.length>25)throw fail(400,'Pilih 1–25 notifikasi.');
 for(const i of input.items)if(typeof i?.id!=='string'||!i.id||i.id.length>200||typeof i.revision!=='string'||!i.revision||i.revision.length>500)throw fail(400,'Notifikasi tidak valid.');
 db.exec('BEGIN IMMEDIATE');try{const q=source(a,now);const matching=db.prepare(q.cte+" SELECT DISTINCT v.id,v.revision FROM visible v JOIN json_each(?) j ON v.id=json_extract(j.value,'$.id') AND v.revision=json_extract(j.value,'$.revision')").all(...q.args,JSON.stringify(input.items));
 const write=db.prepare('INSERT INTO notification_reads VALUES(?,?,?,?) ON CONFLICT(user_id,notice_id) DO UPDATE SET revision=excluded.revision,read_at=excluded.read_at');let changed=0;
 for(const row of matching){write.run(a.id,row.id,row.revision,now.toISOString());changed++;}
 db.exec('COMMIT');return {marked:changed};}catch(e){db.exec('ROLLBACK');throw e;}
}
