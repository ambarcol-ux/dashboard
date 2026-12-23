'use client';
import {useVerifiedAccess} from '@/components/VerifiedAccessProvider';
import { totalPorCobrar, type Cobro } from '@/lib/cobros';
import { collectPages } from '@/lib/collect-pages';
import { descargarRecaudoExcel, descargarRecaudoPdf, type RecaudoInforme } from '@/lib/recaudo-informe';

import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Toaster, toast } from 'sonner';
import { Loader2, DollarSign } from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import EventTypeByChannel from '@/components/EventTypeByChannel';
import FunnelReport from '@/components/FunnelReport';
import SalesBySite from '@/components/SalesBySite';
import TableroCEO from '@/components/TableroCEO';
import TopVestidos from '@/components/TopVestidos';

export default function ReportsPage() {
  const readAccess = useVerifiedAccess();
  const [user, setUser] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [sedes, setSedes] = useState<any[]>([]);
  const [filters, setFilters] = useState({
    sede: 'global',
    dateRange: 'this_month',
    customStart: '',
    customEnd: ''
  });
  const [fetchingKPIs, setFetchingKPIs] = useState(false);
  const [financeStats, setFinanceStats] = useState({ facturadoTotal: 0, facturadoMes: 0, pendienteRecaudar: 0 });
  // Real collection of the period: contract payments by payment date + dress sales and other cash income (no deposits, no cash base).
  const [recaudoReal, setRecaudoReal] = useState<{ total: number; abonos: number; ajustes: number; ventas: number; otros: number } | null>(null);
  const [recaudoInforme, setRecaudoInforme] = useState<RecaudoInforme | null>(null);

  const formatSedeName = (name: string) => {
    if (!name) return '';
    const lower = name.toLowerCase();
    if (lower === 'bogota') return 'Bogotá';
    if (lower === 'villavicencio') return 'Villavicencio';
    if (lower === 'barranquilla') return 'Barranquilla';
    return name.charAt(0).toUpperCase() + lower.slice(1);
  };

  useEffect(() => {
    const checkUser = async () => {
      const {user, profile} = await readAccess();
      if (user) {
        setUser({ ...user, rol: profile?.rol, nombre: profile?.nombre });
      }
      setLoading(false);
    };
    void checkUser().catch(() => {window.location.href='/login';});
    fetchSedes();
  }, []);

  useEffect(() => {
    fetchKPIs(filters);
  }, [filters.sede, filters.dateRange, filters.customStart, filters.customEnd]);

  const fetchSedes = async () => {
    try {
      const { data, error } = await supabase
        .from('sedes')
        .select('id, nombre')
        .eq('activo', true);
      
      if (error) throw error;
      setSedes(data || []);
    } catch (err) {
      console.error('Error fetching sedes:', err);
    }
  };

  const getStartEndDates = (range: string, customStart: string, customEnd: string) => {
    const now = new Date();
    let start: Date;
    let end: Date = new Date();
  
    switch (range) {
      case 'this_month':
        start = new Date(now.getFullYear(), now.getMonth(), 1);
        break;
      case 'last_month':
        start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
        end = new Date(now.getFullYear(), now.getMonth(), 0, 23, 59, 59);
        break;
      case 'last_3_months':
        start = new Date(now.getFullYear(), now.getMonth() - 2, 1);
        break;
      case 'this_year':
        start = new Date(now.getFullYear(), 0, 1);
        break;
      case 'custom':
        start = customStart ? new Date(customStart) : new Date(now.getFullYear(), 0, 1);
        end = customEnd ? new Date(customEnd) : new Date();
        if (customEnd) {
          end.setHours(23, 59, 59);
        }
        break;
      default:
        start = new Date(now.getFullYear(), now.getMonth(), 1);
    }
    return { startDate: start.toISOString(), endDate: end.toISOString() };
  };

  const fetchKPIs = async (currentFilters: typeof filters) => {
    setFetchingKPIs(true);
    try {
      const { startDate, endDate } = getStartEndDates(
        currentFilters.dateRange, 
        currentFilters.customStart, 
        currentFilters.customEnd
      );

      // 2. Financial Queries
      let globalFinanceQuery = supabase
        .from('contratos')
        .select('valor_total')
        .neq('estado', 'cancelado')
        .gte('created_at', startDate)
        .lte('created_at', endDate);

      let monthlyFinanceQuery = supabase
        .from('contratos')
        .select('valor_total')
        .neq('estado', 'cancelado')
        .gte('created_at', startDate)
        .lte('created_at', endDate);

      let pendingFinanceQuery = supabase
        .from('contratos')
        .select('estado, valor_total, total_arreglos, anticipo, saldo, total_multas')
        .gte('created_at', startDate)
        .lte('created_at', endDate);

      if (currentFilters.sede !== 'global') {
        globalFinanceQuery = globalFinanceQuery.eq('sede_id', currentFilters.sede);
        monthlyFinanceQuery = monthlyFinanceQuery.eq('sede_id', currentFilters.sede);
        pendingFinanceQuery = pendingFinanceQuery.eq('sede_id', currentFilters.sede);
      }

      // Load all in parallel
      const [globalRes, monthlyRes, pendingRes, sedesRes] = await Promise.all([
        globalFinanceQuery,
        monthlyFinanceQuery,
        pendingFinanceQuery,
        supabase.from('sedes').select('id, nombre')
      ]);

      if (globalRes.error) throw globalRes.error;
      if (monthlyRes.error) throw monthlyRes.error;
      if (pendingRes.error) throw pendingRes.error;
      if (sedesRes.error) throw sedesRes.error;


      // Process Finance
      const totalFacturadoGlobal = (globalRes.data || []).reduce((acc, c) => acc + (Number(c.valor_total) || 0), 0);
      const totalFacturadoMes = (monthlyRes.data || []).reduce((acc, c) => acc + (Number(c.valor_total) || 0), 0);
      const totalPendienteDb = totalPorCobrar((pendingRes.data || []) as Cobro[]);

      setFinanceStats({
        facturadoTotal: totalFacturadoGlobal,
        facturadoMes: totalFacturadoMes,
        pendienteRecaudar: totalPendienteDb
      });

      const dia = (iso: string) => new Date(iso).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
      const desde = dia(startDate), hasta = dia(endDate), sede = currentFilters.sede !== 'global' ? currentFilters.sede : null;
      try {
        const [pg, cj] = await Promise.all([
          collectPages((a, b) => { let q = supabase.from('pagos').select('id,valor_pagado,observaciones,fecha_pago,medio_pago,contratos!inner(sede_id,numero_contrato,cliente_nombre)').is('anulado_at', null).gte('fecha_pago', desde).lte('fecha_pago', hasta + 'T23:59:59').order('id').range(a, b); if (sede) q = q.eq('contratos.sede_id', sede); return q; }),
          collectPages((a, b) => { let q = supabase.from('caja_movimientos').select('id,valor,categoria,origen,fecha,descripcion,medio').eq('tipo', 'ingreso').is('anulado_at', null).gte('fecha', desde).lte('fecha', hasta).not('categoria', 'in', '("Base de caja","Pago de contrato")').or('origen.is.null,origen.in.(venta,venta_abono)').order('id').range(a, b); if (sede) q = q.eq('sede_id', sede); return q; }),
        ]);
        // «Ajuste:» payments were already collected (in Siigo) and registered late in the ERP.
        const pagos = pg as { valor_pagado: number; observaciones: string | null }[], caja = cj as { valor: number; categoria: string | null; origen: string | null }[];
        const sum = <T,>(l: T[], v: (x: T) => number) => l.reduce((t, x) => t + v(x), 0);
        const ajustes = sum(pagos.filter(x => String(x.observaciones || '').startsWith('Ajuste:')), x => Number(x.valor_pagado || 0));
        const abonos = sum(pagos, x => Number(x.valor_pagado || 0)) - ajustes;
        const ventas = sum(caja.filter(x => x.origen === 'venta' || x.origen === 'venta_abono' || x.categoria === 'Venta de vestido'), x => Number(x.valor || 0));
        const otros = sum(caja, x => Number(x.valor || 0)) - ventas;
        setRecaudoReal({ total: abonos + ajustes + ventas + otros, abonos, ajustes, ventas, otros });
        type PagoFila = { valor_pagado: number; observaciones: string | null; fecha_pago: string; medio_pago: string | null; contratos: { numero_contrato: string | null; cliente_nombre: string | null } | null };
        type CajaFila = { valor: number; categoria: string | null; origen: string | null; fecha: string; descripcion: string | null; medio: string | null };
        setRecaudoInforme({
          sede: sede ? (sedes.find((x: { id: string; nombre: string }) => x.id === sede)?.nombre || 'Sede') : 'Todas las sedes', desde, hasta,
          abonos: (pg as unknown as PagoFila[]).map(x => ({ fecha: String(x.fecha_pago).slice(0, 10), contrato: x.contratos?.numero_contrato || '', clienta: String(x.contratos?.cliente_nombre || '').trim(), valor: Number(x.valor_pagado || 0), medio: x.medio_pago || '', ajuste: String(x.observaciones || '').startsWith('Ajuste:') })).sort((a, b) => b.fecha.localeCompare(a.fecha)),
          otros: (cj as unknown as CajaFila[]).map(x => ({ fecha: x.fecha, concepto: x.descripcion || x.categoria || 'Ingreso', valor: Number(x.valor || 0), medio: x.medio || '', venta: x.origen === 'venta' || x.categoria === 'Venta de vestido' })).sort((a, b) => b.fecha.localeCompare(a.fecha)),
        });
      } catch { setRecaudoReal(null); setRecaudoInforme(null); }

    } catch (err: any) {
      console.error('Error fetching KPIs:', err?.message || JSON.stringify(err) || err);
      toast.error('Error al cargar estadísticas.');
    } finally {
      setFetchingKPIs(false);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.href = '/login';
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50">
        <Loader2 className="w-10 h-10 animate-spin text-rose-500" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] flex">
      <Toaster position="top-right" richColors />
      
      <Sidebar user={user} handleLogout={handleLogout} activePage="reports" />

      <main className="flex-1 p-8 overflow-y-auto">
        <div className="max-w-7xl mx-auto space-y-8 animate-in fade-in slide-in-from-bottom-2 duration-700">
          <TableroCEO onFiltro={(sede, desde, hasta) => setFilters(f => ({ ...f, sede: sede || 'global', dateRange: 'custom', customStart: desde, customEnd: hasta }))} />

          <details className="group bg-white rounded-2xl border border-gray-100"><summary className="cursor-pointer list-none p-4 font-black text-gray-800 flex justify-between items-center">🧾 Recaudo del periodo y pendiente por cobrar (con informe PDF y Excel)<span className="text-gray-400 group-open:rotate-180 transition-transform">▾</span></summary><div className="px-4 pb-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
             {/* Recaudado real del periodo */}
             <div className="bg-white p-6 rounded-[2rem] shadow-sm border-2 border-emerald-200 flex items-center gap-5">
                <div className="p-4 bg-emerald-600 rounded-2xl text-white">
                   <DollarSign className="w-6 h-6" />
                </div>
                <div>
                   <p className="text-[10px] font-black text-emerald-700 uppercase tracking-widest leading-none mb-1">Recaudado del periodo (real)</p>
                   <h3 className="text-2xl font-black text-gray-900 leading-none tracking-tighter">
                     {fetchingKPIs ? '...' : recaudoReal === null ? '—' : `$${recaudoReal.total.toLocaleString('es-CO')}`}
                   </h3>
                   <p className="text-[10px] text-gray-400 font-bold mt-1">Lo que entró · sin depósitos</p>
                   {recaudoReal && !fetchingKPIs && <ul className="text-[11px] text-gray-600 font-bold mt-2 space-y-0.5">
                     <li>Abonos de contratos: ${recaudoReal.abonos.toLocaleString('es-CO')}</li>
                     {recaudoReal.ajustes > 0 && <li title="Pagos que ya estaban en Siigo y se registraron tarde en el ERP">Abonos registrados tarde (ajuste): ${recaudoReal.ajustes.toLocaleString('es-CO')}</li>}
                     {recaudoReal.ventas > 0 && <li>Ventas de vestidos: ${recaudoReal.ventas.toLocaleString('es-CO')}</li>}
                     {recaudoReal.otros > 0 && <li>Otros ingresos (arreglos, accesorios…): ${recaudoReal.otros.toLocaleString('es-CO')}</li>}
                   </ul>}
                   {recaudoInforme && !fetchingKPIs && <div className="flex gap-2 mt-3">
                     <button type="button" onClick={() => void descargarRecaudoPdf(recaudoInforme)} className="px-3 py-1.5 rounded-xl bg-gray-900 text-white text-[11px] font-black">⬇ Informe PDF</button>
                     <button type="button" onClick={() => void descargarRecaudoExcel(recaudoInforme)} className="px-3 py-1.5 rounded-xl border border-gray-200 text-gray-700 text-[11px] font-black">⬇ Excel</button>
                   </div>}
                </div>
             </div>

             {/* Card 3: Pendiente por Recaudar */}
             <div className="bg-white p-6 rounded-[2rem] shadow-sm border-2 border-emerald-100 flex items-center gap-5 group hover:bg-emerald-50 transition-all bg-emerald-50/20">
                <div className="p-4 bg-emerald-500 rounded-2xl text-white shadow-lg shadow-emerald-100 group-hover:scale-110 transition-transform">
                   <DollarSign className="w-6 h-6" />
                </div>
                <div>
                   <p className="text-[10px] font-black text-emerald-600 uppercase tracking-widest leading-none mb-1">Pendiente por Recaudar</p>
                   <h3 className="text-2xl font-black text-gray-900 leading-none tracking-tighter">
                     {fetchingKPIs ? '...' : `$${financeStats.pendienteRecaudar.toLocaleString('es-CO')}`}
                   </h3>
                </div>
             </div>
            </div>
          </div></details>
          <details className="group bg-white rounded-2xl border border-gray-100"><summary className="cursor-pointer list-none p-4 font-black text-gray-800 flex justify-between items-center">👗 Top 10 vestidos que más dinero producen<span className="text-gray-400 group-open:rotate-180 transition-transform">▾</span></summary><div className="px-4 pb-4">
            <TopVestidos sede={filters.sede !== 'global' ? filters.sede : null} />
          </div></details>
          <details className="group bg-white rounded-2xl border border-gray-100"><summary className="cursor-pointer list-none p-4 font-black text-gray-800 flex justify-between items-center">📈 Contratos por sede, mes a mes<span className="text-gray-400 group-open:rotate-180 transition-transform">▾</span></summary><div className="px-4 pb-4">
            <SalesBySite />
          </div></details>
          <details className="group bg-white rounded-2xl border border-gray-100"><summary className="cursor-pointer list-none p-4 font-black text-gray-800 flex justify-between items-center">🔎 Análisis semanal del embudo de citas<span className="text-gray-400 group-open:rotate-180 transition-transform">▾</span></summary><div className="px-4 pb-4">
            <FunnelReport />
          </div></details>
          <details className="group bg-white rounded-2xl border border-gray-100"><summary className="cursor-pointer list-none p-4 font-black text-gray-800 flex justify-between items-center">🎉 Evento vs. Pre XV por canal<span className="text-gray-400 group-open:rotate-180 transition-transform">▾</span></summary><div className="px-4 pb-4">
            <EventTypeByChannel sede={filters.sede} {...getStartEndDates(filters.dateRange, filters.customStart, filters.customEnd)} />
          </div></details>

        </div>
      </main>
    </div>
  );
}

