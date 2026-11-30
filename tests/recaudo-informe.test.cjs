const assert=require('node:assert/strict'),compile=require('./compile.cjs');
const {resumenRecaudo}=compile('lib/recaudo-informe.ts');
const r={sede:'Pereira',desde:'2026-11-01',hasta:'2026-11-30',
 abonos:[{fecha:'2026-11-04',contrato:'PERE-0008',clienta:'A',valor:410000,medio:'Efectivo',ajuste:false},{fecha:'2026-11-09',contrato:'PERE-0014',clienta:'B',valor:450000,medio:'Transferencia',ajuste:true},{fecha:'2026-11-12',contrato:'PERE-0015',clienta:'C',valor:1110000,medio:'Transferencia, Efectivo',ajuste:false}],
 otros:[{fecha:'2026-11-23',concepto:'Venta 1051',valor:5600000,medio:'Transferencia',venta:true},{fecha:'2026-11-21',concepto:'Alquiler corona',valor:50000,medio:'Efectivo',venta:false}]};
const s=resumenRecaudo(r);
assert.equal(s.abonos,1520000);assert.equal(s.ajustes,450000);assert.equal(s.ventas,5600000);assert.equal(s.otros,50000);assert.equal(s.total,7620000);
assert.equal(s.medios.reduce((t,[,x])=>t+x.v,0),s.total);assert.equal(s.medios.reduce((t,[,x])=>t+x.n,0),5);
assert.equal(JSON.stringify(s.medios[0]),JSON.stringify(['Transferencia',{n:2,v:6050000}]));assert.equal(JSON.stringify(s.medios.find(([m])=>m.startsWith('Mixto'))[1]),JSON.stringify({n:1,v:1110000}));
console.log('PASS: recaudo report totals split abonos / late payments / sales / other income and add up by payment method.');
