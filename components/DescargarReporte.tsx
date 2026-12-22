'use client';
import { useEffect, useRef, useState } from 'react';
import { Download, FileSpreadsheet, FileText, Loader2, Paperclip } from 'lucide-react';
import { descargarReporteExcel, descargarReportePdf, type Reporte } from '@/lib/reporte-descarga';

/** «Descargar ▾» button for Finance screens: Excel or PDF of exactly what is on screen (same filters). */
export default function DescargarReporte({ reporte, disabled = false, className = '', conSoportes = false }: { reporte: () => Reporte | null | Promise<Reporte | null>; disabled?: boolean; className?: string; conSoportes?: boolean }) {
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(''), [error, setError] = useState('');
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, [open]);
  const bajar = async (tipo: 'excel' | 'pdf' | 'soportes') => {
    setOpen(false); setError(''); setBusy(tipo);
    try {
      const r = await reporte();
      if (!r) { setError('No hay datos para descargar todavía.'); return; }
      if (tipo === 'excel') await descargarReporteExcel(r);
      else if (tipo === 'soportes' && !r.soportes?.length) { setError('Esta lista no tiene soportes para anexar.'); return; }
      else await descargarReportePdf(r, { conSoportes: tipo === 'soportes' });
    } catch (e) { setError(e instanceof Error ? e.message : 'No se pudo generar el archivo.'); }
    finally { setBusy(''); }
  };
  return <div ref={ref} className={`relative inline-block ${className}`}>
    <button type="button" disabled={disabled || !!busy} onClick={() => setOpen(o => !o)} aria-haspopup="menu" aria-expanded={open}
      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-gray-200 bg-white text-sm font-black text-gray-700 hover:bg-gray-50 disabled:opacity-50">
      {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Download className="w-4 h-4" />} {busy ? (busy === 'soportes' ? 'Anexando soportes…' : 'Generando…') : 'Descargar'} <span aria-hidden>▾</span>
    </button>
    {open && <div role="menu" className="absolute right-0 z-30 mt-1 w-52 rounded-xl border border-gray-200 bg-white p-1 shadow-lg">
      <button role="menuitem" type="button" onClick={() => void bajar('excel')} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-bold text-emerald-700 hover:bg-emerald-50"><FileSpreadsheet className="w-4 h-4" /> Excel</button>
      <button role="menuitem" type="button" onClick={() => void bajar('pdf')} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-bold text-rose-700 hover:bg-rose-50"><FileText className="w-4 h-4" /> PDF</button>
      {conSoportes && <button role="menuitem" type="button" onClick={() => void bajar('soportes')} className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-bold text-rose-700 hover:bg-rose-50"><Paperclip className="w-4 h-4" /> PDF con soportes</button>}
    </div>}
    {error && <p role="alert" className="absolute right-0 mt-1 w-60 text-xs font-bold text-red-600">{error}</p>}
  </div>;
}
