/** Kit de piezas del vestido (orden del dueño, 29/12/2026): lo que sale y vuelve con el vestido, con su valor de reposición.
 *  null = aún sin revisar (el inventario lo avisa); [] = no lleva piezas sueltas. */
export const PIEZAS=['Mangas desmontables','Moño o lazo','Guantes','Collar','Capa','Cola desmontable','Cancán o enagua','Tocado o corona','Cinturón','Estola','Aretes'] as const;
export type Pieza={nombre:string;valor:number};
export const piezasDe=(v:unknown):Pieza[]|null=>Array.isArray(v)?v.filter(p=>p&&typeof p==='object'&&String((p as Pieza).nombre||'').trim()).map(p=>({nombre:String((p as Pieza).nombre).trim(),valor:Math.max(0,Number((p as Pieza).valor)||0)})):null;
/** «Mangas desmontables y moño» para el contrato y el acta. */
export function piezasTexto(ps:Pieza[]|null|undefined){
 if(!ps?.length)return '';
 const n=ps.map(p=>p.nombre.toLowerCase());
 return n.length===1?n[0]:`${n.slice(0,-1).join(', ')} y ${n[n.length-1]}`;
}
