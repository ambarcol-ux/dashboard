// Talento humano: las pruebas de Nexora (pre-nómina calculada a mano, festivos, horarios rotativos y ubicación) corren aquí
// sobre lib/talento, con un «vitest» mínimo (describe/it/expect) para no cambiarlas.
const assert=require('node:assert/strict'),compile=require('./compile.cjs'),path=require('path');
let fallas=0,pasaron=0;const pila=[];
const MATCH=Symbol('matcher');
const parecido=(real,esperado)=>{if(esperado&&esperado[MATCH])return esperado[MATCH](real);if(esperado===null||typeof esperado!=='object')return Object.is(real,esperado)||(typeof esperado==='number'&&real===esperado);
 if(Array.isArray(esperado))return Array.isArray(real)&&esperado.every((v,i)=>parecido(real[i],v));
 if(esperado instanceof Date)return real instanceof Date&&real.getTime()===esperado.getTime();
 return real!=null&&typeof real==='object'&&Object.keys(esperado).every(k=>parecido(real[k],esperado[k]));};
const conMatcher=v=>!!v&&typeof v==='object'&&(!!v[MATCH]||Object.values(v).some(conMatcher));
const expect=real=>{const m=(neg)=>{const ok=(c,msg)=>{if(neg?c:!c)throw new assert.AssertionError({message:(neg?'NO ':'')+msg,actual:real});};return {
 toBe:v=>ok(Object.is(real,v),`toBe ${JSON.stringify(v)} (fue ${JSON.stringify(real)})`),
 toEqual:v=>{let c=true;if(conMatcher(v))return ok(parecido(real,v),`toEqual ${JSON.stringify(v)} (fue ${JSON.stringify(real)})`);try{assert.deepStrictEqual(JSON.parse(JSON.stringify(real)),JSON.parse(JSON.stringify(v)));}catch{c=false;}ok(c,`toEqual ${JSON.stringify(v)} (fue ${JSON.stringify(real)})`);},
 toMatchObject:v=>ok(parecido(real,v),`toMatchObject ${JSON.stringify(v)} (fue ${JSON.stringify(real)})`),
 toBeCloseTo:(v,d=2)=>ok(Math.abs(real-v)<Math.pow(10,-d)/2,`toBeCloseTo ${v} (fue ${real})`),
 toBeGreaterThan:v=>ok(real>v,`> ${v} (fue ${real})`),toBeLessThan:v=>ok(real<v,`< ${v} (fue ${real})`),
 toBeNull:()=>ok(real===null,`null (fue ${JSON.stringify(real)})`),
 toHaveLength:n=>ok(real!=null&&real.length===n,`largo ${n} (fue ${real&&real.length})`),
 toContain:v=>ok(real!=null&&real.includes(v),`contiene ${JSON.stringify(v)}`)};};const r=m(false);r.not=m(true);return r;};
expect.stringContaining=t=>({[MATCH]:r=>typeof r==='string'&&r.includes(t),toJSON:()=>`<contiene ${t}>`});
expect.arrayContaining=a=>({[MATCH]:r=>Array.isArray(r)&&a.every(x=>r.some(y=>parecido(y,x))),toJSON:()=>a});
const describe=(n,f)=>{pila.push(n);f();pila.pop();};
const it=(n,f)=>{const nombre=[...pila,n].join(' › ');try{f();pasaron++;}catch(e){fallas++;console.error('FAIL:',nombre,'—',e.message);}};
it.each=casos=>(n,f)=>casos.forEach(c=>it(`${n} ${JSON.stringify(c)}`,()=>Array.isArray(c)?f(...c):f(c)));
for(const f of ['payroll','holidays','schedule','geo'])compile(path.join('tests/talento',f+'.ts'),{vitest:{describe,it,expect}});
assert.equal(fallas,0,`${fallas} prueba(s) de talento humano fallaron`);
console.log(`PASS: talento humano (${pasaron} casos de Nexora: pre-nómina, festivos, horarios y ubicación)`);
