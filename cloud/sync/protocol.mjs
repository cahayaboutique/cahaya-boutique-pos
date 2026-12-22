// One writer, scoped event journal. No user credentials, free-text reasons or payment references.
const fields={
 sale:'id receipt_no receipt_barcode cashier_id shift_id created_at total paid change_due method items',
 cash_shift:'id cashier_id opened_at closed_at opening_cash counted_cash expected_cash transactions sales operational_date difference breakdown drawer',
 sale_return:'id return_no sale_id variant_id replacement_id quantity replacement_qty replacement_price replacement_name requested_by requested_at inspected_by inspected_at approved_by approved_at status condition name sku color size unit_price purchased_quantity method faktur_no sale_date shift_id processed_by processed_at difference returned_value replacement_value refund_value exchange_value net',
 cash_drawer_movement:'id shift_id actor_id kind amount created_at',
 product:'id code name category archived created_at created_by',
 variant:'id product_id sku barcode color size cost price archived created_at created_by',
 supplier:'id name created_at created_by',
 purchase:'id supplier_id total faktur_no created_at created_by',
 purchase_item:'id purchase_id variant_id quantity unit_cost movement_id name sku barcode color size',
 stock_receipt:'id variant_id kind quantity created_by created_at',
 stock_correction:'id variant_id before_quantity after_quantity delta created_by created_at',
 stock_opname:'id state created_by created_at decided_by decided_at',
 stock_opname_item:'id opname_id variant_id label sku barcode expected counted',
 variant_price_history:'id variant_id old_cost old_price new_cost new_price created_by created_at',
 inventory_balance:'id variant_id quantity damaged_quantity',
};
const ops={sale:{create:1},cash_shift:{open:1,close:2},sale_return:{requested:1,inspected:2,approved:3,completed:4,rejected:5,cancelled:5},cash_drawer_movement:{create:1}};
const snapshotTypes=new Set(["product", "variant", "supplier", "purchase", "purchase_item", "stock_receipt", "stock_correction", "stock_opname", "stock_opname_item", "variant_price_history", "inventory_balance"]);
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const validSource=s=>typeof s==='string'&&/^[a-zA-Z0-9_-]{3,64}$/.test(s);
const amount=x=>typeof x==='number'&&Number.isSafeInteger(x);
const scalar=x=>x===null||typeof x==='string'&&x.length<=500||amount(x);
const pick=(obj,names)=>{const out={};for(const k of names.split(' '))if(Object.hasOwn(obj,k)&&scalar(obj[k]))out[k]=obj[k];return out;};
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
export const maxBytes=96*1024;
export function filtered(type,p){
 if(!Object.hasOwn(fields,type)||!object(p))throw Error('payload_invalid');
 const out=pick(p,fields[type]);
 if(snapshotTypes.has(type)&&fields[type].split(' ').some(k=>!Object.hasOwn(out,k)))throw Error('payload_invalid');
 if(type==='sale'){
  if(!Array.isArray(p.items)||p.items.length<1||p.items.length>60||!amount(p.total))throw Error('payload_invalid');
  out.items=p.items.map(i=>{if(!object(i))throw Error('payload_invalid');return pick(i,'id variant_id name sku barcode color size quantity price cost unit_price unit_cost subtotal');});
 }
 if(type==='cash_shift'){
  if(object(p.breakdown))out.breakdown=pick(p.breakdown,'CASH QRIS TRANSFER DEBIT CREDIT');
  if(object(p.drawer))out.drawer=pick(p.drawer,'cash_in cash_out deposits');
 }
 return out;
}
export function validateEvent(e){
 if(!object(e)||e.protocol!==1||!validSource(e.source)||typeof e.event_id!=='string'||!uuid.test(e.event_id)||
  !Object.hasOwn(fields,e.aggregate_type)||typeof e.aggregate_id!=='string'||!e.aggregate_id||e.aggregate_id.length>(snapshotTypes.has(e.aggregate_type)?200:100)||
  (snapshotTypes.has(e.aggregate_type)?e.operation!=='snapshot'||!Number.isSafeInteger(e.version)||e.version<1:!Object.hasOwn(ops[e.aggregate_type],e.operation)||ops[e.aggregate_type][e.operation]!==e.version)||
  e.idempotency_key!==e.aggregate_type+':'+e.aggregate_id+':'+e.version||
  typeof e.created_at!=='string'||!Number.isFinite(Date.parse(e.created_at))||!object(e.payload))throw Error('event_invalid');
 // Require the serialized data to contain only the projected fields and matching ID.
 if(String(e.payload.id)!==e.aggregate_id||JSON.stringify(filtered(e.aggregate_type,e.payload))!==JSON.stringify(e.payload))throw Error('payload_invalid');
 const canonical={protocol:1,source:e.source,event_id:e.event_id,idempotency_key:e.idempotency_key,aggregate_type:e.aggregate_type,aggregate_id:e.aggregate_id,operation:e.operation,version:e.version,created_at:e.created_at,payload:e.payload};
 if(JSON.stringify(canonical)!==JSON.stringify(e))throw Error('event_invalid');
 return canonical;
}
export function envelope(row,source){return validateEvent({protocol:1,source,event_id:row.event_id,idempotency_key:row.idempotency_key,aggregate_type:row.aggregate_type,aggregate_id:row.aggregate_id,operation:row.operation,version:row.version,created_at:row.created_at,payload:filtered(row.aggregate_type,JSON.parse(row.payload_json))});}
export async function digest(s){const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s));return Array.from(new Uint8Array(b),x=>x.toString(16).padStart(2,'0')).join('');}
