const assert=require('node:assert/strict'),compile=require('./compile.cjs');
const {recoveryV2Payload,openWindowPayload,inboxCopy}=compile('lib/first-visit-messaging.ts');
const c={id:'t',fecha:'2026-12-15',hora:'15:00:00',cliente_nombre:'Ana María',telefono:'3001234567',sede_id:'s',modalidad:'presencial'};
const p=recoveryV2Payload(c);
assert.equal(p.template.name,'ambar_cita_reprogramar_v2');assert.equal(p.to,'573001234567');
assert.equal(JSON.stringify(p.template.components[0].parameters.map(x=>x.text)),JSON.stringify(['Ana','15 de diciembre de 2026']));
assert.equal(JSON.stringify(p.template.components.slice(1).map(b=>b.parameters[0].payload)),JSON.stringify(['rp_reagendar','rp_asesora']));
assert.match(inboxCopy('recuperar',c,'Bogotá',p),/15 de diciembre de 2026/);
const w=openWindowPayload('recuperar',c,'Bogotá','https://x');
if(w){assert.doesNotMatch(w.texto,/Hoy|vestidos listos/);assert.equal(w.payload.interactive.action.buttons[0].reply.id,'rp_reagendar');}
console.log('PASS: recovery v2 template with real date and buttons');
