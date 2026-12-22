import {drawerPeriod} from './cash-drawer.mjs';
const fail=(message)=>Object.assign(Error(message),{status:400});
const DAY=86400000,WIB=7*3600000;
const dateAt=t=>new Date(t+WIB).toISOString().slice(0,10);
const iso=t=>new Date(t).toISOString();
const methods=['CASH','QRIS','TRANSFER','DEBIT','CREDIT'];
export function emptyStock(db,page=1){
 const where=' FROM active_variants v JOIN active_products p ON p.id=v.product_id JOIN inventory_stock s ON s.variant_id=v.id WHERE s.quantity<=0';
 const total=db.prepare('SELECT count(*) AS total,count(DISTINCT p.id) AS products'+where).get();
 const pages=Math.max(1,Math.ceil(total.total/50));page=Math.max(1,Math.min(pages,Number.isSafeInteger(page)?page:1));
 const rows=db.prepare('SELECT p.name,p.code,p.category,v.id,v.sku,v.barcode,v.color,v.size,s.quantity'+where+' ORDER BY p.name,v.color,v.size,v.id LIMIT 50 OFFSET ?').all((page-1)*50);
 return {...total,rows,page,pages};
}
export function periodRange(period,anchor,now=new Date()){
 const today=dateAt(now.getTime());anchor=anchor||today;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(anchor)||anchor<'2026-01-01'||anchor>today)throw fail('Tanggal laporan tidak valid (mulai 2026 hingga hari ini).');
 const t=Date.parse(anchor+'T00:00:00+07:00');
 if(!Number.isFinite(t)||dateAt(t)!==anchor)throw fail('Tanggal laporan tidak valid.');
 let from=t,to=t+DAY;
 const local=new Date(t+WIB),y=local.getUTCFullYear(),m=local.getUTCMonth();
 if(period==='week'){from=t-((local.getUTCDay()+6)%7)*DAY;to=from+7*DAY;}
 else if(period==='month'){from=Date.UTC(y,m,1)-WIB;to=Date.UTC(y,m+1,1)-WIB;}
 else if(period==='year'){from=Date.UTC(y,0,1)-WIB;to=Date.UTC(y+1,0,1)-WIB;}
 else if(period!=='day')throw fail('Periode laporan tidak valid.');
 return {period,anchor,from:iso(from),to:iso(to),start:dateAt(from),end:dateAt(to-DAY),sampleAt:now.toISOString()};
}
export function report(db,period,anchor,now=new Date()){
 const range=periodRange(period,anchor,now),{from,to}=range;
 const sales=db.prepare('SELECT count(*) AS transactions,coalesce(sum(total),0) AS gross FROM pos_sales WHERE created_at>=? AND created_at<?').get(from,to);
 const items=db.prepare('SELECT coalesce(sum(i.quantity),0) AS units,coalesce(sum(i.unit_cost*i.quantity),0) AS cogs FROM pos_sale_items i JOIN pos_sales s ON s.id=i.sale_id WHERE s.created_at>=? AND s.created_at<?').get(from,to);
 const returns=db.prepare('SELECT count(*) AS count,coalesce(sum(returned_value),0) AS returnedValue,coalesce(sum(replacement_value),0) AS replacementValue,coalesce(sum(difference),0) AS adjustment FROM sale_return_settlements WHERE processed_at>=? AND processed_at<?').get(from,to);
 const purchases=db.prepare('SELECT count(*) AS count,coalesce(sum(total),0) AS total FROM purchases WHERE created_at>=? AND created_at<?').get(from,to);
 const payment=Object.fromEntries(methods.map(m=>[m,0]));
 for(const x of db.prepare('SELECT p.method,sum(p.amount) AS total FROM pos_payments p JOIN pos_sales s ON s.id=p.sale_id WHERE s.created_at>=? AND s.created_at<? GROUP BY p.method').all(from,to))payment[x.method]+=x.total;
 for(const x of db.prepare('SELECT method,sum(difference) AS total FROM sale_return_settlements WHERE processed_at>=? AND processed_at<? GROUP BY method').all(from,to))payment[x.method]+=x.total;
 const rows=new Map();
 const grouping=period==='year'?'%Y-%m':'%Y-%m-%d';
 const bucket=key=>{if(!rows.has(key))rows.set(key,{date:key,transactions:0,gross:0,adjustment:0,purchases:0});return rows.get(key);};
 for(const x of db.prepare("SELECT strftime(? ,created_at,'+7 hours') AS date,count(*) AS transactions,sum(total) AS gross FROM pos_sales WHERE created_at>=? AND created_at<? GROUP BY date").all(grouping,from,to))Object.assign(bucket(x.date),x);
 for(const x of db.prepare("SELECT strftime(? ,processed_at,'+7 hours') AS date,sum(difference) AS adjustment FROM sale_return_settlements WHERE processed_at>=? AND processed_at<? GROUP BY date").all(grouping,from,to))Object.assign(bucket(x.date),x);
 for(const x of db.prepare("SELECT strftime(? ,created_at,'+7 hours') AS date,sum(total) AS purchases FROM purchases WHERE created_at>=? AND created_at<? GROUP BY date").all(grouping,from,to))Object.assign(bucket(x.date),x);
 // Include all elapsed dates, even when no activity; future dates are not shown.
 const nowDate=dateAt(now.getTime());
 for(let t=Date.parse(from);t<Date.parse(to)&&dateAt(t)<=nowDate;t+=DAY)bucket(dateAt(t).slice(0,period==='year'?7:10));
 return {drawer:drawerPeriod(db,from,to),range,...sales,...items,grossProfit:sales.gross-items.cogs,returns,net:sales.gross+returns.adjustment,purchases,payment,rows:[...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)).map(x=>({...x,net:x.gross+x.adjustment}))};
}
// Self-contained standard PDF 1.4; no external dependencies or default printer.
export function reportPdf(d){
 const rp=x=>'Rp '+Number(x).toLocaleString('id-ID');
 const periods={day:'Harian',week:'Mingguan',month:'Bulanan',year:'Tahunan'};
 const safe=s=>String(s).replace(/[^\x20-\x7e]/g,'?').replace(/[()\\]/g,'\\$&');
 const pages=[];let commands=[],y=0;
 function txt(x,y,size,s,bold=false){commands.push('BT /'+(bold?'F2':'F1')+' '+size+' Tf '+x+' '+y+' Td ('+safe(s)+') Tj ET');}
 function start(){commands=[];commands.push('0.13 0.13 0.13 rg 0 756 595 86 re f','0.78 0.61 0.24 rg 0 752 595 4 re f','0.95 0.85 0.57 rg');txt(36,805,20,'CAHAYA BOUTIQUE',true);txt(36,780,12,'Laporan '+periods[d.range.period]+' | '+d.range.start+' - '+d.range.end+' WIB');commands.push('0.12 0.12 0.12 rg');y=724;}
 function finish(){txt(36,30,9,'Development / simulasi | halaman '+(pages.length+1));pages.push(commands.join('\n')+'\n');}
 function line(label,v){txt(36,y,11,label);txt(330,y,11,v,true);y-=20;}
 function tableHeader(){commands.push('0.96 0.92 0.83 rg 36 '+(y-7)+' 523 20 re f','0.15 0.15 0.15 rg');for(const [x,name] of [[40,'Tanggal'],[139,'Trx'],[183,'Omzet'],[278,'Retur +/-'],[374,'Bersih'],[470,'Pembelian']])txt(x,y,9,name,true);y-=22;}
 start();txt(36,y,13,'Ringkasan transaksi',true);y-=24;
 line('Transaksi penjualan',d.transactions);line('Unit terjual sebelum retur',d.units);line('Omzet sebelum retur',rp(d.gross));line('Nilai barang dikembalikan',rp(d.returns.returnedValue));line('Nilai barang pengganti',rp(d.returns.replacementValue));line('Penjualan bersih setelah penyesuaian retur',rp(d.net));line('HPP penjualan sebelum retur',rp(d.cogs));line('Laba kotor sebelum retur dan biaya',rp(d.grossProfit));line('Pembelian supplier ('+d.purchases.count+' transaksi)',rp(d.purchases.total));
 y-=10;txt(36,y,12,'Metode pembayaran (neto penyesuaian retur)',true);y-=22;
 for(const m of methods)line(({CASH:'Tunai',QRIS:'QRIS',TRANSFER:'Transfer',DEBIT:'Debit',CREDIT:'Kartu kredit'})[m],rp(d.payment[m]));
 y-=8;txt(36,y,9,'Laba kotor bukan laba bersih; kas POS bukan saldo kas toko.');y-=16;txt(36,y,9,'Retur dihitung menurut tanggal penyelesaian, bukan tanggal penjualan awal.');y-=28;txt(36,y,12,'Rekap aktivitas per '+(d.range.period==='year'?'bulan':'tanggal'),true);y-=20;
 // Separate page so cash reconciliation never collides with detailed sales table.
 if(d.drawer){txt(36,y,9,'Rincian mutasi kas dan selisih shift terdapat di halaman terakhir.');y-=20;}
 tableHeader();
 for(const r of d.rows){if(y<65){finish();start();tableHeader();}for(const [x,v] of [[40,r.date],[139,r.transactions],[183,rp(r.gross)],[278,rp(r.adjustment)],[374,rp(r.net)],[470,rp(r.purchases)]])txt(x,y,8,v);y-=17;}
 finish();
 if(d.drawer){start();txt(36,y,14,'Mutasi kas manual dan rekonsiliasi shift',true);y-=27;line('Kas masuk',rp(d.drawer.cash_in));line('Kas keluar',rp(d.drawer.cash_out));line('Setoran ke pemilik',rp(d.drawer.deposits));line('Shift ditutup dalam periode',d.drawer.closed);line('Total kekurangan kas',rp(d.drawer.shortage));line('Total kelebihan kas',rp(d.drawer.overage));y-=12;txt(36,y,10,'Setoran bukan biaya usaha. Mutasi manual bukan omzet.');y-=19;txt(36,y,10,'Selisih dihitung dari shift yang ditutup dalam periode.');finish();}
 const objs=['<< /Type /Catalog /Pages 2 0 R >>','', '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>'];
 const kids=[];for(const stream of pages){const i=objs.length+1;kids.push(i+' 0 R');objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents '+(i+1)+' 0 R >>','<< /Length '+Buffer.byteLength(stream,'ascii')+' >>\nstream\n'+stream+'endstream');}
 objs[1]='<< /Type /Pages /Count '+pages.length+' /Kids ['+kids.join(' ')+'] >>';
 let pdf='%PDF-1.4\n',offset=[0];for(let i=0;i<objs.length;i++){offset.push(Buffer.byteLength(pdf,'ascii'));pdf+=(i+1)+' 0 obj\n'+objs[i]+'\nendobj\n';}
 const xref=Buffer.byteLength(pdf,'ascii');pdf+='xref\n0 '+offset.length+'\n0000000000 65535 f \n'+offset.slice(1).map(x=>String(x).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size '+offset.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';return Buffer.from(pdf,'ascii');
}
