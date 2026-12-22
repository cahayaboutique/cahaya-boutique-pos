// Daily KPIs derive from committed SQLite records, not login/shift status.
// WIB is UTC+07:00. Range endpoints are ISO UTC to match stored timestamps.
const methods=['CASH','QRIS','TRANSFER','DEBIT','CREDIT'];
const DAY=86400000, WIB=7*3600000;
function dayAt(t){return new Date(t+WIB).toISOString().slice(0,10);}
function dayStart(day){return Date.parse(day+'T00:00:00+07:00');}
export function ownerSales(db,now=new Date(),page=1){
 const day=dayAt(now.getTime()),start=dayStart(day),iso=t=>new Date(t).toISOString();
 const from=iso(start),to=iso(start+DAY),week=iso(start-6*DAY);
 const saleStats=db.prepare('SELECT COUNT(*) AS transactions,COALESCE(SUM(total),0) AS gross FROM pos_sales WHERE created_at>=? AND created_at<?').get(from,to);
 const items=db.prepare('SELECT COALESCE(SUM(i.quantity),0) AS units,COALESCE(SUM(i.subtotal-i.unit_cost*i.quantity),0) AS grossProfit FROM pos_sale_items i JOIN pos_sales s ON s.id=i.sale_id WHERE s.created_at>=? AND s.created_at<?').get(from,to);
 const returns=db.prepare('SELECT COUNT(*) AS count,COALESCE(SUM(returned_value),0) AS returnedValue,COALESCE(SUM(replacement_value),0) AS replacementValue,COALESCE(SUM(difference),0) AS adjustment FROM sale_return_settlements WHERE processed_at>=? AND processed_at<?').get(from,to);
 const payment=Object.fromEntries(methods.map(m=>[m,0]));
 for(const row of db.prepare('SELECT p.method,SUM(p.amount) AS amount FROM pos_payments p JOIN pos_sales s ON s.id=p.sale_id WHERE s.created_at>=? AND s.created_at<? GROUP BY p.method').all(from,to))payment[row.method]=row.amount;
 for(const row of db.prepare('SELECT method,SUM(difference) AS amount FROM sale_return_settlements WHERE processed_at>=? AND processed_at<? GROUP BY method').all(from,to))payment[row.method]+=row.amount;
 const daily=Array.from({length:7},(_,i)=>({day:dayAt(start+(i-6)*DAY),gross:0,adjustment:0,transactions:0}));
 const byDay=new Map(daily.map(x=>[x.day,x]));
 for(const row of db.prepare("SELECT date(created_at,'+7 hours') AS day,SUM(total) AS gross,COUNT(*) AS transactions FROM pos_sales WHERE created_at>=? AND created_at<? GROUP BY day").all(week,to))Object.assign(byDay.get(row.day),row);
 for(const row of db.prepare("SELECT date(processed_at,'+7 hours') AS day,SUM(difference) AS adjustment FROM sale_return_settlements WHERE processed_at>=? AND processed_at<? GROUP BY day").all(week,to))Object.assign(byDay.get(row.day),row);
 const categories=db.prepare("SELECT p.category,SUM(i.subtotal) AS gross,SUM(i.quantity) AS units FROM pos_sale_items i JOIN pos_sales s ON s.id=i.sale_id JOIN product_variants v ON v.id=i.variant_id JOIN products p ON p.id=v.product_id WHERE s.created_at>=? AND s.created_at<? GROUP BY p.category ORDER BY gross DESC,p.category LIMIT 30").all(from,to);
 const pageSize=50,pages=Math.max(1,Math.ceil(saleStats.transactions/pageSize));
 page=Math.max(1,Math.min(pages,Number.isSafeInteger(page)?page:1));
 const sales=db.prepare(`SELECT s.id,s.created_at,printf('%s%08d',c.prefix,c.id) AS faktur_no,coalesce(up.full_name,u.username) AS cashier,s.total,p.method,sh.closed_at,
 (SELECT coalesce(sum(i.quantity),0) FROM pos_sale_items i WHERE i.sale_id=s.id) AS units,
 (SELECT count(*) FROM sale_returns r JOIN sale_return_settlements rs ON rs.return_id=r.id WHERE r.sale_id=s.id) AS completedReturns
 FROM pos_sales s JOIN pos_receipt_codes c ON c.sale_id=s.id JOIN pos_payments p ON p.sale_id=s.id JOIN users u ON u.id=s.cashier_id LEFT JOIN user_profiles up ON up.user_id=u.id JOIN cash_shifts sh ON sh.id=s.shift_id
 WHERE s.created_at>=? AND s.created_at<? ORDER BY s.created_at DESC,s.id DESC LIMIT ? OFFSET ?`).all(from,to,pageSize,(page-1)*pageSize);
 // Shift report is a full-shift total, including any sales before midnight.
 const shifts=db.prepare(`SELECT sh.id,coalesce(up.full_name,u.username) AS cashier,sh.opened_at,sh.closed_at,sh.opening_cash,sh.counted_cash,
 (SELECT count(*) FROM pos_sales s WHERE s.shift_id=sh.id) AS transactions,
 (SELECT coalesce(sum(s.total),0) FROM pos_sales s WHERE s.shift_id=sh.id)+(SELECT coalesce(sum(difference),0) FROM sale_return_settlements r WHERE r.shift_id=sh.id) AS netSales,
 (SELECT drawer_expected FROM cash_drawer_balances d WHERE d.id=sh.id) AS expected_cash
 FROM cash_shifts sh JOIN users u ON u.id=sh.cashier_id LEFT JOIN user_profiles up ON up.user_id=u.id
 WHERE sh.opened_at<? AND (sh.closed_at IS NULL OR sh.closed_at>=?) ORDER BY sh.closed_at IS NOT NULL,sh.opened_at DESC LIMIT 100`).all(to,from);
 const shiftCounts=db.prepare('SELECT count(*) AS total,coalesce(sum(closed_at IS NULL),0) AS open,coalesce(sum(closed_at IS NOT NULL),0) AS closed FROM cash_shifts WHERE opened_at<? AND (closed_at IS NULL OR closed_at>=?)').get(to,from);
 return {day,...saleStats,...items,returns,net:saleStats.gross+returns.adjustment,payment,daily,categories,sales,page,pages,pageSize,shifts,shiftCounts,average:saleStats.transactions?Math.round(saleStats.gross/saleStats.transactions):0};
}
