// After an expense is saved (Gastos or a cash egreso), offer to mark the matching pending fixed payment as paid, without a second egreso.
import {supabase} from '@/lib/supabase';

type Sugerencia={id:string;concepto:string;vence:string;valor:number};
const cop=(n:number)=>'$'+Math.round(Number(n)).toLocaleString('es-CO');
const fecha=(d:string)=>new Date(d+'T12:00:00').toLocaleDateString('es-CO',{day:'numeric',month:'long'});

/** Returns a short message when a fixed payment was linked, or '' when there was nothing to link or the user said no. */
export async function ofrecerPagoFijo(origen:{gasto?:string|null;mov?:string|null}):Promise<string>{
 const ids={p_gasto:origen.gasto||null,p_mov:origen.gasto?null:origen.mov||null};
 if(!ids.p_gasto&&!ids.p_mov)return '';
 const {data,error}=await supabase.rpc('pagos_fijos_sugerir',ids);
 if(error||!data?.length)return '';
 for(const s of data as Sugerencia[]){
  if(!window.confirm(`¿Este es el pago de «${s.concepto}» que vence el ${fecha(s.vence)} (${cop(s.valor)})?\n\nSi dices que sí, ese pago fijo queda pagado con este gasto y se apaga su alerta. No se registra otro gasto.`))continue;
  const {error:e}=await supabase.rpc('pagos_fijos_vincular',{p_cuota:s.id,...ids});
  return e?`No se pudo marcar el pago fijo: ${e.message}`:`Pago fijo «${s.concepto}» marcado como pagado.`;
 }
 return '';
}
