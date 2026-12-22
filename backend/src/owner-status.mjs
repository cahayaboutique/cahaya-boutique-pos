import {ownerSales} from './owner-sales.mjs';
import {inventoryTotals} from './inventory.mjs';
export function ownerStatus(db,page=1){
 const roles=['KASIR','STOKER'];
 const employees={KASIR:{registered:0,active:0,activeSessions:0},STOKER:{registered:0,active:0,activeSessions:0}};
 for(const row of db.prepare('SELECT role_id,COUNT(*) AS registered,SUM(active) AS active FROM users WHERE NOT EXISTS (SELECT 1 FROM archived_accounts a WHERE a.user_id=users.id) AND role_id IN (?,?) GROUP BY role_id').all(...roles)){
  employees[row.role_id].registered=row.registered;
  employees[row.role_id].active=row.active;
 }
 for(const row of db.prepare('SELECT u.role_id,COUNT(DISTINCT u.id) AS n FROM user_sessions s JOIN users u ON u.id=s.user_id WHERE s.revoked_at IS NULL AND s.expires_at>? AND u.active=1 AND NOT EXISTS (SELECT 1 FROM archived_accounts a WHERE a.user_id=u.id) AND u.role_id IN (?,?) GROUP BY u.role_id').all(new Date().toISOString(),...roles))employees[row.role_id].activeSessions=row.n;
 const now=new Date(),sales=ownerSales(db,now,page),inventory=inventoryTotals(db);
 return {sampleAt:now.toISOString(),sales,employees,cloudConnected:false,development:true,modules:{sales:true,inventory:true,finance:false,shifts:true,returns:true},metrics:{sales:sales.gross,stock:inventory.units,cash:null,profit:null},inventory,version:'1.0.8-dev'};
}
