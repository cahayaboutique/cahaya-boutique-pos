import os from 'node:os';
import {inventoryTotals} from './inventory.mjs';
import {statfsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const projectPath=fileURLToPath(new URL('../../',import.meta.url));
function cpuTotals(){let idle=0,total=0;for(const c of os.cpus()){idle+=c.times.idle;for(const n of Object.values(c.times))total+=n;}return {idle,total};}
let previous=cpuTotals();
let lastCpu=null,lastCpuAt=Date.now();
function cpuPercent(){const at=Date.now();if(at-lastCpuAt<1000)return lastCpu;const cur=cpuTotals(),total=cur.total-previous.total,idle=cur.idle-previous.idle;previous=cur;lastCpuAt=at;lastCpu=total>0?Math.max(0,Math.min(100,Math.round(100*(1-idle/total)))):null;return lastCpu;}
export function developerStatus(db){
 const total=os.totalmem(),free=os.freemem();let disk=null;
 try{const d=statfsSync(projectPath);if(d.blocks>0)disk={totalBytes:d.blocks*d.bsize,availableBytes:d.bavail*d.bsize};}catch{/* unavailable: no fabricated value */}
 const queue={pending:0,sending:0,acked:0,error:0};for(const x of db.prepare('SELECT status,COUNT(*) AS n FROM sync_queue GROUP BY status').all())queue[x.status]=x.n;
 const devices={pending:0,approved:0,revoked:0};for(const x of db.prepare('SELECT status,COUNT(*) AS n FROM devices GROUP BY status').all())devices[x.status]=x.n;
 const audit=db.prepare("SELECT created_at,actor_role,action FROM audit_logs WHERE action IN ('bootstrap.created','session.login','session.logout') OR action LIKE 'staff.%' OR action LIKE 'inventory.%' OR action LIKE 'supplier.%' OR action LIKE 'purchase.%' OR action LIKE 'printer.%' OR action LIKE 'return.%' OR action LIKE 'device.%' OR action LIKE 'system.backup.%' ORDER BY created_at DESC LIMIT 12").all();
 return {inventory:inventoryTotals(db),sampleAt:new Date().toISOString(),cpuPercent:cpuPercent(),cores:os.cpus().length,memory:{totalBytes:total,freeBytes:free,usedPercent:total?Math.round(100*(1-free/total)):null},disk,systemUptimeSeconds:Math.floor(os.uptime()),apiUptimeSeconds:Math.floor(process.uptime()),database:{reachable:db.prepare('SELECT 1 AS ok').get().ok===1,sqlite:db.prepare('SELECT sqlite_version() AS v').get().v},queue,devices,audit,version:'1.0.8-dev',cloudSyncImplemented:false,backupImplemented:false};
}
