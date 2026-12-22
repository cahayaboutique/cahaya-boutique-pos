'use strict';
(()=>{
 // Code128 symbol widths; alternating bar and space from left to right.
 const patterns=('212222 222122 222221 121223 121322 131222 122213 122312 132212 221213 221312 231212 112232 122132 122231 113222 123122 123221 223211 221132 221231 213212 223112 312131 311222 321122 321221 312212 322112 322211 212123 212321 232121 111323 131123 131321 112313 132113 132311 211313 231113 231311 112133 112331 132131 113123 113321 133121 313121 211331 231131 213113 213311 213131 311123 311321 331121 312113 312311 332111 314111 221411 431111 111224 111422 121124 121421 141122 141221 112214 112412 122114 122411 142112 142211 241211 221114 413111 241112 134111 111242 121142 121241 114212 124112 124211 411212 421112 421211 212141 214121 412121 111143 111341 131141 114113 114311 411113 411311 113141 114131 311141 411131 211412 211214 211232 2331112').split(' ');
 function encode(value){
  if(typeof value!=='string'||!value.length||value.length>64||!/^[\x20-\x7e]+$/.test(value))throw Error('Barcode harus berupa karakter ASCII yang dapat dicetak.');
  let codes=[];
  if(/^(?:[0-9]{2})+$/.test(value))codes=[105,...value.match(/../g).map(Number)];
  else if(/^CB(?:[0-9]{2})+$/.test(value))codes=[104,35,34,99,...value.slice(2).match(/../g).map(Number)];
  else codes=[104,...Array.from(value,c=>c.charCodeAt(0)-32)];
  const checksum=codes.reduce((sum,c,i)=>sum+c*(i||1),0)%103;
  codes.push(checksum,106);
  const widths=codes.flatMap(code=>Array.from(patterns[code],Number));
  // Every normal symbol has six runs. Stop has seven; all runs alternate.
  const modules=20+widths.reduce((a,b)=>a+b,0);
  return {codes,widths,modules};
 }
 function draw(canvas,value){
  const symbol=encode(value);
  if(symbol.modules>184)throw Error('Barcode terlalu panjang untuk label 50 × 30 mm. Gunakan label lebih lebar atau barcode internal yang lebih pendek.');
  const unit=4;canvas.width=symbol.modules*unit;canvas.height=160;
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Canvas tidak tersedia.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.fillStyle='#000';
  let x=10*unit;for(const [i,w] of symbol.widths.entries()){if(i%2===0)ctx.fillRect(x,0,w*unit,canvas.height);x+=w*unit;}
  return symbol;
 }
 globalThis.CBCode128={encode,draw};
})();
