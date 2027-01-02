'use client';

import ManualVideos from '@/components/ManualVideos';
import React, { useState, useMemo, useEffect } from 'react';
import { BookOpen, Search, Menu, X, ChevronRight, CheckCircle2, AlertTriangle, Lightbulb, Play, ArrowRight, LayoutDashboard, CalendarDays, ShoppingBag, HandCoins, Package, TrendingUp, Handshake, Clock, ShieldCheck, Store, Truck, Images, Gift, Wallet, Receipt, BarChart3, Mail, Settings, UserCircle, Sparkles, ClipboardList, Printer, ArrowLeft } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { supabase } from '@/lib/supabase';
import { PROTOCOLOS, IndicadorAmbar, PuntajeAmbar } from '@/components/ManualAmbar';
import AuditoriaSede from '@/components/AuditoriaSede';
import { AcademiaAvance, EvaluacionAmbar } from '@/components/AcademiaAmbar';

import { MANUAL_DATA, MANUAL_ALL, sinMarcas, normalizar, RELLENO, FAMILIA, raiz, raicesConsulta, PASAJES, empiezaPalabra, buscarPasajes, pasajesParaIA } from './datos';
import type { Pasaje } from './datos';
type RespuestaIA = { respuesta: string; fuentes: string[]; falta: string };
function PreguntaleAmbar({ pregunta }: { pregunta: string }) {
  const [estado, setEstado] = useState<{ q: string; cargando: boolean; r?: RespuestaIA; error?: string } | null>(null);
  const actual = estado && estado.q === pregunta ? estado : null;
  const preguntar = async () => {
    setEstado({ q: pregunta, cargando: true });
    try {
      const { data } = await supabase.auth.getSession();
      const res = await fetch('/api/manual/consulta', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${data.session?.access_token || ''}` }, body: JSON.stringify({ pregunta, pasajes: pasajesParaIA(pregunta) }) });
      const j = await res.json().catch(() => ({}));
      setEstado(res.ok ? { q: pregunta, cargando: false, r: j as RespuestaIA } : { q: pregunta, cargando: false, error: j.error || 'No pude responder ahora.' });
    } catch { setEstado({ q: pregunta, cargando: false, error: 'Sin conexión. Intenta de nuevo.' }); }
  };
  return (
    <div className="mb-2 rounded-xl border border-indigo-100 bg-indigo-50/60 p-3">
      {!actual?.r && (
        <button type="button" disabled={!!actual?.cargando || pregunta.trim().length < 4} onClick={preguntar} className="w-full flex items-center justify-center gap-2 px-3 py-2 rounded-lg bg-indigo-600 text-white text-xs font-black hover:bg-indigo-700 disabled:opacity-60">
          <Sparkles className="w-4 h-4" /> {actual?.cargando ? 'Buscando la respuesta…' : 'Respóndeme · Pregúntale a Ámbar'}
        </button>
      )}
      {actual?.error && <p className="mt-2 text-xs font-bold text-rose-700">{actual.error}</p>}
      {actual?.r && (
        <div className="text-xs text-gray-800 leading-relaxed">
          <p className="text-[11px] font-black uppercase tracking-widest text-indigo-600 mb-1">✨ Pregúntale a Ámbar</p>
          <p className="whitespace-pre-line font-medium">{actual.r.respuesta}</p>
          {actual.r.fuentes.length > 0 && <p className="mt-2 text-[11px] text-gray-500"><b>Fuente:</b> {actual.r.fuentes.join(' · ')}</p>}
          {actual.r.falta && <p className="mt-2 text-[11px] font-bold text-amber-700">Esto aún no está en el ERP: quedó anotado para que administración lo complete.</p>}
        </div>
      )}
    </div>
  );
}

/** Short piece of the step around the first key word, with the key words highlighted. */
function fragmento(texto: string, rs: string[]) {
  const n = normalizar(texto);
  const ini = Math.min(...rs.map(r => { const m = n.match(new RegExp(`(^|[^a-z0-9])${r}`)); return m && m.index !== undefined ? m.index : Infinity; }));
  const desde = Number.isFinite(ini) ? Math.max(0, ini - 60) : 0;
  const corte = texto.slice(desde, desde + 200), cn = n.slice(desde, desde + 200);
  const partes: React.ReactNode[] = []; let i = 0;
  const re = new RegExp(`(^|[^a-z0-9])((${rs.join('|')})[a-z0-9]*)`, 'g'); let m: RegExpExecArray | null;
  while ((m = re.exec(cn))) { const a = m.index + m[1].length, b = a + m[2].length; if (a > i) partes.push(corte.slice(i, a)); partes.push(<mark key={a} className="bg-amber-200 text-gray-900 rounded px-0.5">{corte.slice(a, b)}</mark>); i = b; }
  partes.push(corte.slice(i));
  return <>{desde > 0 ? '… ' : ''}{partes}{desde + 200 < texto.length ? ' …' : ''}</>;
}

export default function ManualUsuarioPage() {
  const router = useRouter();
  // Volver como en cualquier programa: a la pantalla de donde vino; si abrió el manual directo, al panel principal.
  const volver = () => {
    let interno = false;
    try { interno = !!document.referrer && new URL(document.referrer).origin === window.location.origin && !document.referrer.includes('/dashboard/manuales'); } catch {}
    if (interno && window.history.length > 1) router.back(); else router.push('/dashboard');
  };
  const [activeTab, setActiveTab] = useState(MANUAL_ALL[0].id);
  const [search, setSearch] = useState('');
  // «Cómo lo resuelvo» (Novedades contables) opens the manual with ?q=… already searched.
  useEffect(() => { const q = new URLSearchParams(window.location.search).get('q'); if (q) setTimeout(() => setSearch(q), 0); }, []);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  // «Imprimir este módulo»: the print version holds only the open module (PDF of one tutorial).
  const [soloModulo, setSoloModulo] = useState(false);
  const imprimirModulo = () => { setSoloModulo(true); setTimeout(() => { window.print(); setSoloModulo(false); }, 80); };
  // «Imprimir esta parte»: only one tutorial of the module (e.g. «Anular un abono mal registrado»).
  const [soloSeccion, setSoloSeccion] = useState<number | null>(null);
  const imprimirSeccion = (i: number) => { setSoloSeccion(i); setTimeout(() => { window.print(); setSoloSeccion(null); }, 80); };

  const resultados = useMemo(() => (search.trim() ? buscarPasajes(search) : []), [search]);
  const irA = (modulo: string, seccion: number) => {
    setActiveTab(modulo); setIsSidebarOpen(false);
    setTimeout(() => document.getElementById(`manual-sec-${seccion}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  };
  const filteredData = useMemo(() => {
    if (!search.trim()) return MANUAL_ALL;
    const q = search.toLowerCase();
    return MANUAL_ALL.filter(item => 
      item.title.toLowerCase().includes(q) || 
      item.description.toLowerCase().includes(q) ||
      item.sections.some(sec => 
        sec.title.toLowerCase().includes(q) || 
        (sec.content && sec.content.toLowerCase().includes(q)) ||
        (sec.items && sec.items.some((i: string) => i.toLowerCase().includes(q)))
      )
    );
  }, [search]);

  const activeContent = useMemo(() => {
    return MANUAL_ALL.find(t => t.id === activeTab) || MANUAL_ALL[0];
  }, [activeTab]);

  const renderSection = (section: any, index: number) => {
    switch(section.type) {
      case 'intro':
        return (
          <div key={index} className="mb-8 p-6 bg-gradient-to-r from-emerald-50 to-teal-50 rounded-2xl border border-emerald-100">
            <h3 className="text-lg font-black text-emerald-800 mb-3 flex items-center gap-2">
              <span className="text-2xl">🎯</span> {section.title.replace('🎯 ', '')}
            </h3>
            <p className="text-gray-700 font-medium leading-relaxed">{section.content}</p>
          </div>
        );
      case 'route':
        return (
          <div key={index} className="mb-8">
            <h3 className="text-lg font-black text-gray-900 mb-4 flex items-center gap-2">
              <span className="text-xl">📍</span> {section.title.replace('📍 ', '')}
            </h3>
            <div className="flex items-center gap-3 bg-gray-50 px-5 py-4 rounded-xl border border-gray-200">
              <Menu className="w-5 h-5 text-gray-400" />
              <ArrowRight className="w-4 h-4 text-gray-300" />
              <div 
                className="text-sm font-bold text-gray-700" 
                dangerouslySetInnerHTML={{ __html: section.content.replace(/\*\*(.*?)\*\*/g, '<span class="px-2 py-1 bg-emerald-100 text-emerald-700 rounded-md">$1</span>') }}
              />
            </div>
          </div>
        );
      case 'steps':
        return (
          <div key={index} className="mb-8">
            <h3 className="text-lg font-black text-gray-900 mb-4 flex items-center gap-2">
              <span className="text-xl">📝</span> {section.title.replace('📝 ', '')}
            </h3>
            <div className="space-y-3">
              {section.items.map((item: string, i: number) => (
                <div key={i} className="flex gap-4 p-4 bg-white border border-gray-100 rounded-xl shadow-sm hover:shadow-md transition-shadow">
                  <div className="w-8 h-8 rounded-full bg-indigo-100 text-indigo-600 flex items-center justify-center font-black flex-shrink-0">
                    {i + 1}
                  </div>
                  <p 
                    className="text-gray-700 pt-1 font-medium"
                    dangerouslySetInnerHTML={{ __html: item.replace(/\*\*(.*?)\*\*/g, '<strong class="text-gray-900">$1</strong>') }}
                  />
                </div>
              ))}
            </div>
          </div>
        );
      case 'warning':
        return (
          <div key={index} className="mb-8 p-6 bg-amber-50 rounded-2xl border-l-4 border-amber-500 shadow-sm relative overflow-hidden">
            <AlertTriangle className="absolute -right-4 -bottom-4 w-24 h-24 text-amber-500/10" />
            <h3 className="text-lg font-black text-amber-800 mb-2 flex items-center gap-2">
              <span className="text-xl">⚠️</span> {section.title.replace('⚠️ ', '')}
            </h3>
            <p className="text-amber-900/80 font-medium relative z-10 leading-relaxed">
              <span dangerouslySetInnerHTML={{ __html: section.content.replace(/\*\*(.*?)\*\*/g, '<strong class="text-amber-900 font-black">$1</strong>') }} />
            </p>
          </div>
        );
      case 'example':
        return (
          <div key={index} className="mb-8 p-6 bg-gradient-to-br from-indigo-50 to-purple-50 rounded-2xl border border-indigo-100">
            <h3 className="text-lg font-black text-indigo-900 mb-3 flex items-center gap-2">
              <span className="text-xl">💡</span> {section.title.replace('💡 ', '')}
            </h3>
            <p className="text-indigo-800/80 italic font-medium leading-relaxed flex gap-3">
              <span className="text-2xl">👉</span>
              {section.content}
            </p>
          </div>
        );
      case 'checklist':
        return (
          <div key={index} className="mb-8 p-6 bg-emerald-50/60 rounded-2xl border border-emerald-100">
            <h3 className="text-lg font-black text-emerald-900 mb-3">✅ {section.title.replace('✅ ', '')}</h3>
            <div className="space-y-2">{section.items.map((item: string, i: number) => (
              <label key={i} className="flex items-center gap-3 text-gray-800 font-medium"><input type="checkbox" className="w-5 h-5 accent-emerald-600" />{item}</label>
            ))}</div>
          </div>
        );
      default:
        return null;
    }
  };

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col md:flex-row">
      {/* Botón Móvil */}
      <div className="md:hidden print:hidden p-4 bg-white border-b border-gray-200 flex justify-between items-center z-20">
        <div className="flex items-center gap-2">
          <button type="button" onClick={volver} aria-label="Volver" className="p-2 -ml-2 rounded-lg text-gray-600 hover:bg-gray-100"><ArrowLeft className="w-5 h-5" /></button>
          <span className="flex items-center gap-2 text-indigo-600 font-black"><BookOpen className="w-5 h-5" /> Manual</span>
        </div>
        <button onClick={() => setIsSidebarOpen(!isSidebarOpen)} className="p-2 bg-gray-100 rounded-lg">
          {isSidebarOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
        </button>
      </div>

      {/* En celular el menú va encima de todo; tocar fuera lo cierra */}
      {isSidebarOpen && <div aria-hidden="true" className="fixed inset-0 z-40 bg-black/40 md:hidden print:hidden" onClick={() => setIsSidebarOpen(false)} />}
      {/* Sidebar de Navegación */}
      <div className={`
        fixed inset-y-0 left-0 z-50 md:z-10 w-72 bg-white border-r border-gray-200 flex flex-col transition-transform duration-300 md:relative md:translate-x-0 print:hidden
        ${isSidebarOpen ? 'translate-x-0 shadow-2xl' : '-translate-x-full'}
      `}>
        <div className="p-6 border-b border-gray-100 hidden md:block">
          <button type="button" onClick={volver} className="mb-4 -ml-1 inline-flex items-center gap-1.5 text-sm font-bold text-gray-500 hover:text-indigo-600"><ArrowLeft className="w-4 h-4" /> Volver</button>
          <div className="w-12 h-12 bg-indigo-100 rounded-xl flex items-center justify-center text-indigo-600 mb-4 shadow-sm">
            <BookOpen className="w-6 h-6" />
          </div>
          <h1 className="text-2xl font-black text-gray-900 tracking-tight">Manual de<br/>Usuario</h1>
          <p className="text-xs text-gray-500 font-medium mt-2">Aprende a usar Ámbar ERP de forma fácil y rápida.</p>
        </div>

        <div className="p-4 border-b border-gray-100">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400" />
            <input 
              type="text" 
              placeholder="Buscar tema o pregunta..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full pl-9 pr-4 py-2.5 bg-gray-100 border-transparent rounded-xl text-sm outline-none focus:bg-white focus:border-indigo-300 focus:ring-2 focus:ring-indigo-100 transition-all font-medium"
            />
          </div>
          <button type="button" onClick={() => window.print()} className="mt-3 w-full flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-indigo-600 text-white text-sm font-black hover:bg-indigo-700">
            <Printer className="w-4 h-4" /> Imprimir manual completo
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 space-y-1">
          {search.trim() && <PreguntaleAmbar pregunta={search.trim()} />}
          {search.trim() ? (
            resultados.length === 0 ? (
              <div className="text-center p-6 text-gray-400 text-sm font-medium">No encontré nada con esas palabras 😢 Prueba con otra palabra clave.</div>
            ) : (
              <>
                <p className="px-1 pb-1 text-[11px] font-black uppercase tracking-widest text-gray-400">{resultados.length} resultado{resultados.length === 1 ? '' : 's'}</p>
                {resultados.map((r, k) => (
                  <button key={k} type="button" onClick={() => irA(r.modulo, r.seccion)} className="w-full text-left p-3 rounded-xl hover:bg-indigo-50 border border-transparent hover:border-indigo-100">
                    <p className="text-[11px] font-black text-indigo-600 leading-snug">{r.moduloTitulo} › {r.seccionTitulo}</p>
                    <p className="text-xs text-gray-700 font-medium leading-snug mt-1">{fragmento(r.texto, r.rs)}</p>
                  </button>
                ))}
              </>
            )
          ) : filteredData.length === 0 ? (
            <div className="text-center p-6 text-gray-400 text-sm font-medium">
              No encontré nada con esa palabra 😢
            </div>
          ) : (
            filteredData.map((tab, i) => (
              <React.Fragment key={tab.id}>
              {tab.grupo === 'ambar' && filteredData[i - 1]?.grupo !== 'ambar' && <p className="px-3 pt-4 pb-1 text-[11px] font-black uppercase tracking-widest text-rose-600">✨ Manual Ámbar · Protocolos</p>}
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id);
                  setIsSidebarOpen(false);
                }}
                className={`w-full text-left p-3 rounded-xl flex items-start gap-3 transition-all group
                  ${activeTab === tab.id 
                    ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200' 
                    : 'hover:bg-gray-100 text-gray-700'
                  }
                `}
              >
                <div className={`mt-0.5 ${activeTab === tab.id ? 'text-indigo-200' : 'text-gray-400 group-hover:text-indigo-500'}`}>
                  {tab.icon}
                </div>
                <div>
                  <p className={`font-bold text-sm leading-snug ${activeTab === tab.id ? 'text-white' : 'text-gray-900'}`}>
                    {tab.title}
                  </p>
                </div>
              </button>
              </React.Fragment>
            ))
          )}
        </div>
      </div>

      {/* Contenido Principal */}
      <div className="flex-1 w-full h-screen overflow-y-auto relative bg-gray-50/50 print:hidden">
        
        {/* Decoración de fondo */}
        <div className="fixed top-0 right-0 w-96 h-96 bg-indigo-50 rounded-full blur-3xl -z-10 opacity-60"></div>
        <div className="fixed bottom-0 left-1/4 w-96 h-96 bg-emerald-50 rounded-full blur-3xl -z-10 opacity-60"></div>

        <div className="max-w-4xl mx-auto my-8 bg-white md:rounded-3xl md:shadow-xl md:border md:border-gray-100 overflow-hidden relative">
          
          {/* Cabecera del Artículo */}
          <div className="p-8 md:p-12 bg-gray-900 text-white relative overflow-hidden">
            <div className="absolute top-0 right-0 p-8 opacity-10">
              <BookOpen className="w-48 h-48" />
            </div>
            <div className="relative z-10">
              <span className="px-3 py-1 bg-white/20 text-white text-xs font-black rounded-lg uppercase tracking-wider mb-4 inline-block backdrop-blur-md">
                {activeContent.grupo === 'ambar' ? 'Manual Ámbar · Protocolo' : 'Guía Oficial'}
              </span>
              <h1 className="text-3xl md:text-5xl font-black mb-4 tracking-tight leading-tight">
                {activeContent.title}
              </h1>
              <p className="text-gray-300 text-lg md:text-xl font-medium max-w-2xl">
                {activeContent.description}
              </p>
              <button type="button" onClick={imprimirModulo} className="mt-5 inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white text-gray-900 text-sm font-black hover:bg-gray-100">
                <Printer className="w-4 h-4" /> Imprimir / descargar este módulo
              </button>
            </div>
          </div>

          {/* Cuerpo del Artículo */}
          <div className="p-8 md:p-12">
            {activeContent.indicador === 'puntaje' ? <div className="mb-8"><PuntajeAmbar /></div> : activeContent.indicador === 'auditoria' || activeContent.indicador === 'academia' ? null : activeContent.indicador && <IndicadorAmbar clave={activeContent.indicador} />}
            <ManualVideos key={`v-${activeContent.id}`} modulo={activeContent.id} />
            {activeContent.sections.map((sec, i) => sec.type === 'steps' ? (
              <div key={i} id={`manual-sec-${i}`} className="scroll-mt-6">
                <div className="flex justify-end -mb-6 relative z-10"><button type="button" onClick={() => imprimirSeccion(i)} title="Imprimir o descargar solo esta parte" className="flex items-center gap-1 px-2.5 py-1 rounded-lg border border-gray-200 bg-white text-[11px] font-bold text-gray-600 hover:text-indigo-700 hover:border-indigo-300"><Printer className="w-3.5 h-3.5" /> Imprimir esta parte</button></div>
                {renderSection(sec, i)}
              </div>
            ) : <div key={i} id={`manual-sec-${i}`} className="scroll-mt-6">{renderSection(sec, i)}</div>)}
            {activeContent.indicador === 'auditoria' && <AuditoriaSede />}
            {activeContent.indicador === 'academia' && <AcademiaAvance />}
            {activeContent.grupo === 'ambar' && <EvaluacionAmbar key={activeContent.id} clave={activeContent.id} />}
          </div>
          
        </div>

        {/* Footer */}
        <div className="text-center text-gray-400 text-sm font-medium pb-8">
          ¿Tienes más dudas? Consulta con el administrador del sistema.<br/>
          Hecho con ❤️ para el equipo de Ámbar Couture.
        </div>
      </div>

      {/* Versión para imprimir: todos los módulos seguidos (Imprimir manual completo) */}
      <div className="hidden print:block w-full p-6 text-black">
        <h1 className="text-3xl font-black mb-2">Manual de usuario · ERP Ámbar Couture</h1>
        <p className="mb-6 text-gray-600">{soloSeccion !== null || soloModulo ? 'Tutorial del módulo' : 'Guía módulo por módulo para todo el equipo.'}</p>
        {(soloSeccion !== null ? [{ ...activeContent, sections: [activeContent.sections[soloSeccion]].filter(Boolean) }] : soloModulo ? [activeContent] : MANUAL_DATA).map(m => (
          <section key={m.id} className="mb-10" style={{ breakInside: 'avoid-page' }}>
            <h2 className="text-2xl font-black border-b-2 border-gray-300 pb-2 mb-2">{m.title}</h2>
            <p className="mb-4 text-gray-600">{m.description}</p>
            {m.sections.map((sec, i) => renderSection(sec, i))}
          </section>
        ))}
      </div>
      
    </div>
  );
}
