const assert=require('node:assert/strict'),compile=require('./compile.cjs');
const {diasCruce,diasHabiles,saldoVacaciones,diasNoRemunerados,estadoContrato}=compile('lib/rrhh.ts');
assert.equal(diasCruce('2026-11-25','2026-12-05','2026-12-01','2026-12-31'),5);
assert.equal(diasCruce('2026-11-01','2026-11-05','2026-12-01','2026-12-31'),0);
// 07/12 to 13/12/2026: Monday 7, Tuesday 8 (holiday), …, Sunday 13 → 5 working days.
assert.equal(diasHabiles('2026-12-07','2026-12-13'),5);
const aus=[{id:'1',empleado_id:'e',tipo:'vacaciones',desde:'2026-07-01',hasta:'2026-07-10',dias_habiles:8,remunerada:true},
 {id:'2',empleado_id:'e',tipo:'licencia_no_remunerada',desde:'2026-12-30',hasta:'2027-01-03',dias_habiles:null,remunerada:false},
 {id:'3',empleado_id:'e',tipo:'licencia_no_remunerada',desde:'2026-12-10',hasta:'2026-12-11',dias_habiles:null,remunerada:false,anulado_at:'x'}];
const s=saldoVacaciones('2025-12-16','2026-12-16',aus,'e');assert.equal(s.causados,15);assert.equal(s.tomados,8);assert.equal(s.saldo,7);
assert.equal(saldoVacaciones(null,'2026-12-16',aus,'e').saldo,-8);
assert.equal(diasNoRemunerados(aus,'e','2026-12-01','2026-12-31',30),2);
assert.equal(diasNoRemunerados(aus,'otra','2026-12-01','2026-12-31',30),0);
const base={tipo_contrato:'termino_fijo',contrato_fin:'2026-12-31',periodo_prueba_fin:null,terminado_fecha:null};
assert.equal(estadoContrato(base,'2026-12-16').tono,'alerta');
assert.equal(estadoContrato({...base,contrato_fin:'2027-01-20'},'2026-12-16').tono,'aviso');
assert.equal(estadoContrato({...base,contrato_fin:'2027-06-30'},'2026-12-16').texto,'Vigente');
assert.equal(estadoContrato({...base,tipo_contrato:null},'2026-12-16').texto,'Sin contrato registrado');
assert.match(estadoContrato({...base,contrato_fin:'2026-12-10'},'2026-12-16').texto,/Venció hace 6 días/);
assert.match(estadoContrato({...base,terminado_fecha:'2026-12-31'},'2026-12-16').texto,/Terminado/);
console.log('rrhh ok');
