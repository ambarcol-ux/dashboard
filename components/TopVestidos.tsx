'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { TrendingUp, Loader2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import DressThumb from '@/components/DressThumb';

/** Tablero CEO › Top 10 dresses by money produced (rpc ranking_vestidos, same rule as Inventario › Rotación). Compact table with its own period. */
type Fila = { puesto: number; id: string; codigo: string; nombre: string | null; talla: string | null; tipo: string | null; sede: string | null; foto: string | null; veces: number; ingresos: number; ultimo: string | null; retorno: number | null };
type Ranking = { total: number; vestidos: number; top: Fila[] };

const PERIODOS = [['3', '3 meses'], ['12', '12 meses'], ['ano', 'Este año'], ['todo', 'Todo']] as const;
const plata = (n: number) => '$' + Math.round(n || 0).toLocaleString('es-CO');
const hoyCo = () => new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
const desdeDe = (p: string) => {
  const h = hoyCo();
  if (p === 'todo') return '2000-01-01';
  if (p === 'ano') return `${h.slice(0, 4)}-01-01`;
  const d = new Date(`${h}T12:00:00Z`); d.setUTCMonth(d.getUTCMonth() - Number(p)); return d.toISOString().slice(0, 10);
};
const diasDesde = (f: string) => Math.round((Date.parse(`${hoyCo()}T12:00:00Z`) - Date.parse(`${f}T12:00:00Z`)) / 86400000);

export default function TopVestidos({ sede }: { sede: string | null }) {
  const [periodo, setPeriodo] = useState<string>('12');
  const [data, setData] = useState<Ranking | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let vivo = true;
    void supabase.rpc('ranking_vestidos', { p_desde: desdeDe(periodo), p_hasta: hoyCo(), p_sede: sede }).then(({ data }) => {
      if (vivo) { setData((data as Ranking | null) || null); setCargando(false); }
    });
    return () => { vivo = false; };
  }, [periodo, sede]);

  const top = data?.top || [], suma = top.reduce((t, f) => t + Number(f.ingresos || 0), 0);
  const pct = data?.total ? Math.round((suma / Number(data.total)) * 100) : 0;
  const max = Math.max(1, ...top.map(f => Number(f.ingresos || 0)));

  return (
    <div className="bg-white rounded-[2rem] p-5 sm:p-8 shadow-xl shadow-rose-100/20 border border-rose-50">
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-rose-500 rounded-xl text-white"><TrendingUp className="w-5 h-5" /></div>
          <div>
            <h2 className="text-lg font-black text-gray-900 leading-tight">Top 10 vestidos que más dinero producen</h2>
            <p className="text-[11px] text-gray-500">Solo contratos válidos. El valor de cada contrato se reparte entre sus vestidos.</p>
          </div>
        </div>
        <div className="flex gap-1 bg-gray-50 p-1 rounded-xl">
          {PERIODOS.map(([id, label]) => (
            <button key={id} type="button" onClick={() => { setCargando(true); setPeriodo(id); }} className={`px-3 py-1.5 rounded-lg text-[11px] font-black ${periodo === id ? 'bg-rose-500 text-white' : 'text-gray-500 hover:bg-white'}`}>{label}</button>
          ))}
        </div>
      </div>

      {cargando ? (
        <div className="flex items-center justify-center gap-2 py-12 text-gray-400"><Loader2 className="w-5 h-5 animate-spin text-rose-500" /><span className="text-xs font-bold">Calculando…</span></div>
      ) : !top.length ? (
        <p className="py-10 text-center text-sm font-bold text-gray-400">Sin alquileres en este periodo.</p>
      ) : (<>
        <p className="mb-3 rounded-xl bg-amber-50 px-4 py-2.5 text-[13px] text-amber-900">
          Estos 10 vestidos produjeron <b>{plata(suma)}</b>: el <b>{pct}%</b> de lo alquilado por los {data?.vestidos} vestidos que salieron en el periodo ({plata(Number(data?.total || 0))}).
        </p>
        <div className="divide-y divide-gray-100">
          {top.map(f => {
            const dias = f.ultimo ? diasDesde(f.ultimo) : null;
            return (
              <div key={f.id} className="flex items-center gap-3 py-2.5">
                <span className={`w-6 shrink-0 text-center text-sm font-black ${f.puesto <= 3 ? 'text-amber-500' : 'text-gray-400'}`}>{f.puesto}</span>
                {f.foto ? <DressThumb src={f.foto} alt={f.codigo} className="w-10 h-12 shrink-0 rounded-lg object-cover" /> : <div className="w-10 h-12 shrink-0 rounded-lg bg-rose-50" />}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-black text-gray-900">{f.codigo} <span className="font-medium text-gray-500">· {f.nombre || 'Sin nombre'}</span></div>
                  <div className="truncate text-[11px] text-gray-500">{[f.tipo, f.talla && `Talla ${f.talla}`, f.sede].filter(Boolean).join(' · ')}</div>
                  <div className="mt-1 h-1.5 rounded-full bg-gray-100"><div className="h-1.5 rounded-full bg-rose-400" style={{ width: `${(Number(f.ingresos) / max) * 100}%` }} /></div>
                </div>
                <div className="shrink-0 text-right">
                  <div className="text-sm font-black text-gray-900">{plata(f.ingresos)}</div>
                  <div className="text-[11px] text-gray-500">{f.veces} alquiler{f.veces === 1 ? '' : 'es'}{f.retorno != null ? ` · se pagó ${f.retorno}×` : ''}</div>
                  {dias != null && <div className={`text-[10px] font-bold ${dias > 60 ? 'text-red-600' : 'text-gray-400'}`}>{dias > 60 ? `Sin salir hace ${dias} días` : `Último: hace ${dias} día${dias === 1 ? '' : 's'}`}</div>}
                </div>
              </div>
            );
          })}
        </div>
        <Link href="/admin/inventory?tab=rotacion" className="mt-3 inline-block text-xs font-black text-rose-600 hover:underline">Ver todos los vestidos en Rotación →</Link>
      </>)}
    </div>
  );
}
