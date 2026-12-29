'use client';
import { avisoFechasCitas } from '@/lib/medidas-ficha';
import { isRetiredDress } from '@/lib/inventory';
import { todasLasFilas } from '@/lib/todas-las-filas';
import { fichaBloquea, fichaFaltantes, plazoTexto } from '@/lib/dress-completeness';
import PaymentSupportUpload from '@/components/PaymentSupportUpload';
import { SUPPORT_BUCKET, type UploadedSupport } from '@/lib/payment-support';
import {canEditSavedRecords} from '@/lib/saved-record-editing';

import PreXvFields from '@/components/PreXvFields';
import ContractVisitPicker from '@/components/ContractVisitPicker';
import DataAuthorization, { saveDataAuthorization } from '@/components/DataAuthorization';
import { commercialPending, COMMERCIAL_REQUIRED, type AuthChoice, type AuthState } from '@/lib/data-authorization';
import { generateBlockedRanges, rangesOverlap } from '@/lib/availability';
import { initialDepositAmount } from '@/lib/initial-deposit';
import { contractSuggestedDeposit } from '@/lib/deposit-rules';
import ContractAllyMode, { ALLY_DISCOUNT, EMPTY_ALLY_MODE, allyModeError, allyModePayload, type ContractAllyModeValue } from '@/components/ContractAllyMode';
import ContractRetabloSection, { EMPTY_CONTRACT_RETABLO, retabloError, saveContractRetablo, type ContractRetabloValue } from '@/components/retablos/ContractRetabloSection';
import { type PrexvData } from '@/lib/prexv';
import React, { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { requireInvoice, INVOICE_REQUIRED_MESSAGE } from '@/lib/invoice-validation';
import { Toaster, toast } from 'sonner';
import {
  Save, User, Calendar, DollarSign, MapPin, Phone, Mail,
  FileText, Briefcase, Camera, Scissors, ShieldCheck, Tag, Plus, Trash2, CheckCircle2, Loader2, AlertTriangle, Clock,
  ChevronLeft, XCircle
} from 'lucide-react';
import { useRouter } from 'next/navigation';
import { saldoContrato } from '@/lib/saldo';
import { cop } from '@/lib/rental-price';
import AccountTypeOptions from '@/components/AccountTypeOptions';
import { accountLabel, keyError } from '@/lib/bank-keys';
import { useFieldRequired } from '@/lib/module-config';
import ApartadoAviso from '@/components/ApartadoAviso';
import { PROMO_FIELDS, promoApplies, promoBenefit, promoDiscount, type Promotion } from '@/lib/promotions';
import ContratoConceptos, { errorConceptos, guardarConceptosContrato, leerConceptosContrato, totalConceptos, type LineaConcepto } from '@/components/ContratoConceptos';

const MONEY_FIELDS = ['valor_total', 'servicios_adicionales', 'anticipo', 'valor_deposito'];
// Deposit returned in cash at the store (instead of a bank account or key).
const DEVOLUCION_EFECTIVO = 'Efectivo';
const NUMERIC_DOCS = ['CC', 'TI', 'NIT'];
// Accessories come from Configuración › Listas (lista 'accesorios'); saved as "Nombre: cantidad".
const ACCESORIO_ALIAS: Record<string, string> = { 'Aro/Gitana': 'Cancán / Aro', 'Cancán': 'Cancán / Aro' };
const leerAccesorio = (a: string) => {
  const [, n = a, r] = a.match(/^(.*?)(?::\s*(.*))?$/) || [];
  const nombre = ACCESORIO_ALIAS[n.trim()] || n.trim(), resto = (r || '').trim();
  const cantidad = !resto ? 1 : /^no$/i.test(resto) ? 0 : Number(resto.match(/\d+/)?.[0] || (/^s[ií]/i.test(resto) ? 1 : 0));
  // Optional reference of the piece (cancán, corona…): "Nombre: 1 · Ref ABC".
  const ref = resto.match(/·\s*Ref\s+(.*)$/i)?.[1]?.trim() || '';
  return { nombre, cantidad, ref };
};
const onlyDigits = (v: string) => v.replace(/[^0-9]/g, '');
/** Money typed as $500.000; the form keeps only the number. */
const moneyShow = (v: unknown) => { const t = String(v ?? '').trim(); if (!t) return ''; const n = /^\d+(\.\d+)?$/.test(t) ? Math.round(Number(t)) : Number(onlyDigits(t)); return Number.isFinite(n) ? cop(n) : ''; };
const moneyValue = (typed: string) => { const d = onlyDigits(typed); return d ? String(Number(d)) : ''; };


/** Empty date inputs are sent as null: the database rejects "" as a date. */
function sinFechasVacias<T extends Record<string, unknown>>(datos: T): T {
  return Object.fromEntries(Object.entries(datos).map(([k, v]) => [k, k.startsWith('fecha') && v === '' ? null : v])) as T;
}
export default function NuevoContratoPage() {
  const router = useRouter();
  const [mounted, setMounted] = useState(false);
  const [loading, setLoading] = useState(false);
  const [editingContractId, setEditingContractId] = useState<string | null>(null);
  const [editingContractNumber, setEditingContractNumber] = useState<string>('');
  const [editingContractState, setEditingContractState] = useState<string>('');
  const [editingSnapshot, setEditingSnapshot] = useState<any>(null);
  const [loadingEditContract, setLoadingEditContract] = useState(false);
  const isEditMode = Boolean(editingContractId);
  const [verificar, setVerificar] = useState(false);
  const hoyElab = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
  // Stores with «Enviar a Siigo» on: the invoice is created by the ERP in Siigo when the contract is saved (its number arrives by itself).
  const [siigoFactura, setSiigoFactura] = useState({ activa: false, tipo_factura: 'electronica', tipo_venta: 'alquiler' });
  const [firstVisit,setFirstVisit]=useState<any>(null);
  const [firstVisitError,setFirstVisitError]=useState('');
  const [firstVisitLoading,setFirstVisitLoading]=useState(false);

  useEffect(() => {
    setMounted(true);
    const id = new URLSearchParams(window.location.search).get('editar');
    if (id) setEditingContractId(id);
  }, []);
  const [sedesList, setSedesList] = useState<any[]>([]);
  const [alistamientoData, setAlistamientoData] = useState<any>(null);
  const [isSubmittingException, setIsSubmittingException] = useState(false);

  // -- New States for Conflict Logic --
  const [conflictSeverity, setConflictSeverity] = useState<'red' | 'yellow' | null>(null);
  const [conflictType, setConflictType] = useState<'preparacion' | 'logistica' | null>(null);
  const [conflictDays, setConflictDays] = useState<number>(5);
  const [conflictDressCode, setConflictDressCode] = useState('');
  const [showConflictModal, setShowConflictModal] = useState(false);
  const [showYellowModal, setShowYellowModal] = useState(false);

  // -- New States for Cross-Branch & Pricing --
  const [userRole, setUserRole] = useState<string>('user');
  const [motivoValores, setMotivoValores] = useState('');
  const [puedeCorregirValores, setPuedeCorregirValores] = useState(false);
  // Admin or 'contratos.corregir_valores_iniciales' (asesora líder) may correct the initial payment and deposit, with reason and history, until the caja is closed.
  const canFixInitial = isEditMode && (String(userRole).toLowerCase() === 'admin' || puedeCorregirValores);
  const [crossBranchWarning, setCrossBranchWarning] = useState<{ active: boolean; origin: string; codigo: string }>({ active: false, origin: '', codigo: '' });
  const [adminAuthorizedTransfer, setAdminAuthorizedTransfer] = useState(false);


  // -- State Principal --
  const [dataAuth, setDataAuth] = useState<AuthChoice>({ tratamiento: false, comercial: null });
  const [dataAuthState, setDataAuthState] = useState<AuthState>(null);
  const [formData, setFormData] = useState({
    // Básicos
    numero_factura: '',
    fecha_elaboracion: '', // chosen in the calendar by whoever makes the contract (required)
    sede: '',
    sede_id: '',
    asesora: '',
    asesora_id: '',
    cliente_nombre: '',
    cliente_documento: '',
    whatsapp: '',
    cliente_email: '',
    direccion: '',
    ciudad: '',
    quinceanera_name: '',

    // Logística
    tipo_evento: 'Evento', // Evento | PreXV | Ambos
    fecha_evento: '',
    fecha_fotografia: '',
    fecha_maquillaje: '',
    incluye_retablo: false,
    incluye_book: false,
    cita_medidas: '',
    por_agendar: false,
    prueba_final: '',
    hora_cita_medidas: '',
    hora_prueba_final: '',
    fecha_entrega: '',
    tipo_entrega: 'Local', // Local | Nacional

    // Finanzas
    valor_total: '',
    servicios_adicionales: '',
    anticipo: '',

    // Depósito
    valor_deposito: '',
    deposito_banco: '',
    deposito_medio: '',
    deposito_tipo_cuenta: '',
    deposito_numero: '',
    deposito_titular: '',
    tipo_documento_cliente: 'CC',
    tipo_documento_titular: 'CC',
    documento_titular: '',
    autoriza_uso_imagen: false
  });

  const [prexv, setPrexv] = useState<PrexvData>({ prexv_componentes: [] });
  const [retablo, setRetablo] = useState<ContractRetabloValue>(EMPTY_CONTRACT_RETABLO);
  const [hadRetablo, setHadRetablo] = useState(false);
  const [aliadoModo, setAliadoModo] = useState<ContractAllyModeValue>(EMPTY_ALLY_MODE);
  const valorAlquilerNum = parseFloat(String(formData.valor_total).replace(/[^0-9.-]+/g, '')) || 0;
  // Aliado: 5% discount only on the dress line (rental value).
  // Configuración › Parámetros: aliado discount and minimum payment (%).
  const [aliadoPct, setAliadoPct] = useState({ descuento: ALLY_DISCOUNT * 100, minimo: 50 });
  useEffect(() => { void supabase.from('config_parametros').select('clave,valor').in('clave', ['aliado_descuento_pct', 'aliado_pago_minimo_pct']).then(({ data }) => {
    const v = Object.fromEntries((data || []).map(r => [r.clave, Number(r.valor)]));
    setAliadoPct(p => ({ descuento: Number.isFinite(v.aliado_descuento_pct) ? v.aliado_descuento_pct : p.descuento, minimo: Number.isFinite(v.aliado_pago_minimo_pct) ? v.aliado_pago_minimo_pct : p.minimo }));
  }); }, []);
  const descuentoAliado = aliadoModo.tiene ? Math.round(valorAlquilerNum * aliadoPct.descuento / 100) : 0;
  const aliadoModoError = () => isEditMode ? (aliadoModo.tiene && !aliadoModo.aliado ? 'En modo Aliado busca y carga el aliado.' : null)
    : allyModeError(aliadoModo, Math.max(0, valorAlquilerNum - descuentoAliado - descuentoPromo) + (parseFloat(String(formData.servicios_adicionales).replace(/[^0-9.-]+/g, '')) || 0), parseFloat(String(formData.anticipo).replace(/[^0-9.-]+/g, '')) || 0, aliadoPct.minimo);
  const sendAllyMeasures = async (contratoId: string) => {
    if (!aliadoModo.tiene) return;
    const { data: s } = await supabase.auth.getSession();
    const r = await fetch('/api/aliados/medidas', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token || ''}` }, body: JSON.stringify({ accion: 'crear', contrato_id: contratoId }) }).catch(() => null);
    if (!r?.ok) toast.error('El contrato se guardó, pero no se pudo enviar al aliado el enlace de medidas. Reenvíalo desde Aliados › Medidas.');
  };
  const syncRetablo = async (contractId: string) => {
    const err = await saveContractRetablo(contractId, retablo, hadRetablo);
    if (err) toast.error(`El contrato se guardó, pero el retablo no se registró: ${err}`);
  };
  const prexvPayload = () => ({
    ...prexv,
    fecha_pre_xv: formData.fecha_fotografia || null,
    ...(isEditMode ? {} : {
      prexv_fotografo_agendado: false,
      prexv_maquilladora_agendada: false,
      prexv_locacion_confirmada: false
    })
  });

  // Items Multi-Vestido
  const [vestidos, setVestidos] = useState<{ vestido_id: string | null; referencia: string; tipo: string; observaciones: string; valor?: string }[]>([
    { vestido_id: null, referencia: '', tipo: 'XV', observaciones: '', valor: '' }
  ]);

  const [bloqueoEspecial, setBloqueoEspecial] = useState<{
    vestido_id: string | null;
    referencia: string;
    fecha: string;
  }>({
    vestido_id: null,
    referencia: '',
    fecha: ''
  });

  const [fechasBloqueoEspecial, setFechasBloqueoEspecial] = useState<string[]>([]);
  const addFechaBloqueoEspecial = () => setFechasBloqueoEspecial(prev => [...prev, '']);
  const updateFechaBloqueoEspecial = (idx: number, value: string) =>
    setFechasBloqueoEspecial(prev => prev.map((fecha, i) => i === idx ? value : fecha));
  const removeFechaBloqueoEspecial = (idx: number) =>
    setFechasBloqueoEspecial(prev => prev.filter((_, i) => i !== idx));

  const [accesoriosSeleccionados, setAccesoriosSeleccionados] = useState<string[]>([]);

  const [metodosPago, setMetodosPago] = useState<string[]>([]);
  const [anticipoSoportes, setAnticipoSoportes] = useState<UploadedSupport[]>([]);
  const [subiendoSoporte, setSubiendoSoporte] = useState(false);
  // «El soporte lo adjunto después»: the initial payment is saved without support (public.registrar_abono_inicial_sin_soporte).
  const [soporteDespues, setSoporteDespues] = useState(false);
  // Initial payment split by method (e.g. $500.000 cash + $500.000 transfer): each part is saved as its own payment so the cash register gets the right method.
  const [montosMedios, setMontosMedios] = useState<Record<string, string>>({});

  // Arreglos dinámicos
  const [arreglos, setArreglos] = useState<{ tipo: string; cm: string; precio: string }[]>([]);
  // Concepts besides the dress (Pre XV, laundry, bows…): their total is the contract's «servicios adicionales».
  const [conceptosLineas, setConceptosLineas] = useState<LineaConcepto[]>([]);
  const cambiarConceptos = (l: LineaConcepto[]) => { setConceptosLineas(l); const t = totalConceptos(l); setFormData(prev => ({ ...prev, servicios_adicionales: t > 0 ? String(t) : '' })); };

  // Totales Calculados
  const [totalArreglos, setTotalArreglos] = useState(0);
  const [saldoCalc, setSaldoCalc] = useState(0);

  // Catálogo Global
  const [vestidosMaestro, setVestidosMaestro] = useState<any[]>([]);
  const [clasificaciones, setClasificaciones] = useState<{ id: number; nombre: string }[]>([]);
  // Promotion (Ventas y CRM › Correo): only on new contracts; active today, for the sede and the selected dresses' type and category.
  const [promos, setPromos] = useState<Promotion[]>([]);
  const [promoId, setPromoId] = useState('');
  useEffect(() => { void supabase.from('promociones').select(PROMO_FIELDS).eq('activo', true).then(({ data }) => setPromos((data || []) as Promotion[])); }, []);
  useEffect(() => {
    if (!formData.sede_id) return;
    let live = true;
    void supabase.rpc('siigo_sede_activa', { p_sede: formData.sede_id }).then(({ data }) => {
      if (!live) return;
      const d = (data || {}) as { activa?: boolean; tipo_factura?: string };
      setSiigoFactura(v => ({ ...v, activa: !!d.activa, tipo_factura: d.tipo_factura || 'electronica' }));
      // Editing keeps the invoice number Siigo gave (read-only below); only an empty one waits for Siigo.
      if (isEditMode) { if (d.activa) setFormData(prev => prev.numero_factura.trim() ? prev : { ...prev, numero_factura: 'SIIGO-PENDIENTE' }); return; }
      setFormData(prev => d.activa ? { ...prev, numero_factura: 'SIIGO-PENDIENTE' } : prev.numero_factura === 'SIIGO-PENDIENTE' ? { ...prev, numero_factura: '' } : prev);
    });
    return () => { live = false; };
  }, [formData.sede_id, isEditMode]);
  const promoDress = vestidos.map(v => vestidosMaestro.find(m => m.id === v.vestido_id)).filter(Boolean);
  const promoFit = (p: Promotion) => promoApplies(p, { sede: formData.sede_id, tipos: promoDress.map(d => d.clasificacion_id), categorias: promoDress.map(d => d.categoria) });
  const promoPicked = isEditMode ? null : promos.find(p => p.id === promoId) || null;
  // Only an applicable promotion gives a discount and is saved on the contract.
  const promoSel = promoPicked && promoFit(promoPicked) ? promoPicked : null;
  const descuentoPromo = promoDiscount(promoSel, valorAlquilerNum);
  const promoPayload = () => (promoSel ? { promocion_id: promoSel.id, descuento_promocion: descuentoPromo } : {});
  useEffect(() => {
    void supabase.from('clasificaciones_vestido').select('id, nombre').then(({ data }) => setClasificaciones(data || []));
  }, []);
  const [loadingVestidos, setLoadingVestidos] = useState(false);
  const [asesorasList, setAsesorasList] = useState<any[]>([]);
  const [misSedes, setMisSedes] = useState<string[]>([]);
  const cuentaObligatoria = useFieldRequired('cuenta_contrato', 'cuenta');
  const [listas, setListas] = useState<{ banco: string[]; tipo_cuenta: string[]; accesorios: string[]; tipos_documento: string[]; contrato_medios_pago: string[] }>({ banco: [], tipo_cuenta: [], accesorios: [], tipos_documento: [], contrato_medios_pago: [] });
  const cargarListas = async (intento = 0): Promise<void> => {
    const { data } = await supabase.from('listas_contrato').select('lista, valor').eq('activo', true).order('orden');
    // An empty answer means the session was still refreshing (the lists always have banks): try again before showing empty selects.
    if (!(data || []).some(x => x.lista === 'banco') && intento < 3) { await new Promise(r => setTimeout(r, 1500)); return cargarListas(intento + 1); }
    setListas({ banco: (data || []).filter(x => x.lista === 'banco').map(x => x.valor), tipo_cuenta: (data || []).filter(x => x.lista === 'tipo_cuenta').map(x => x.valor), accesorios: (data || []).filter(x => x.lista === 'accesorios').map(x => x.valor), tipos_documento: (data || []).filter(x => x.lista === 'tipos_documento').map(x => x.valor), contrato_medios_pago: (data || []).filter(x => x.lista === 'contrato_medios_pago').map(x => x.valor) });
  };
  // Administrator edits the bank / account type lists ("-Valor" removes it).
  const editarLista = async (lista: 'banco' | 'tipo_cuenta') => {
    const v = window.prompt('Escribe el valor a agregar. Para quitar uno, escribe un guion y el nombre (ej.: -Movii).')?.trim();
    if (!v) return;
    const valor = v.replace(/^-/, '').trim();
    const { error } = v.startsWith('-')
      ? await supabase.from('listas_contrato').update({ activo: false }).eq('lista', lista).eq('valor', valor)
      : await supabase.from('listas_contrato').upsert({ lista, valor, activo: true });
    if (error) toast.error(error.message); else { toast.success('Lista actualizada'); void cargarListas(); }
  };
  const [asesorasFiltradas, setAsesorasFiltradas] = useState<any[]>([]);
  const [busyVestidoIds, setBusyVestidoIds] = useState<Set<string>>(new Set());

  // Visit of origin: from ?primeraCita or chosen in the form (search or "Registrar vitrina").
  const loadVisit=(id:string,isLive:()=>boolean=()=>true)=>{
    setFirstVisitLoading(true);setFirstVisitError('');
    return (async()=>{
      const {data:c,error}=await supabase.from('primeras_citas').select('id,codigo,sede_id,cliente_nombre,telefono,email,cliente_documento,estado,promocion_id,ciudad').eq('id',id).single();
      if(error||!c)throw new Error('No puedes acceder a esta primera cita. Vuelve al Calendario.');
      if(c.estado==='cancelada')throw new Error('La visita está cancelada.');
      const {data:existing,error:ce}=await supabase.from('contratos').select('id').eq('primera_cita_id',id).maybeSingle();
      if(ce)throw new Error('No se pudo verificar si la cita ya tiene contrato.');
      if(existing)throw new Error('Esta cita ya tiene un contrato. Ábrelo desde Calendario.');
      const site=sedesList.find(s=>s.id===c.sede_id);if(!site)throw new Error('La sede de la cita no está disponible.');
      if(isLive()){setFirstVisit(c);if(c.promocion_id)setPromoId(prev=>prev||c.promocion_id);setFormData(prev=>({...prev,cliente_nombre:c.cliente_nombre,whatsapp:c.telefono,cliente_email:c.email||'',cliente_documento:prev.cliente_documento||c.cliente_documento||'',ciudad:prev.ciudad||c.ciudad||'',sede_id:site.id,sede:site.nombre}));}
    })().catch(e=>{if(isLive())setFirstVisitError(e.message);}).finally(()=>{if(isLive())setFirstVisitLoading(false);});
  };
  useEffect(()=>{
    const params=new URLSearchParams(window.location.search),id=params.get('primeraCita');
    if(!id||params.has('editar')||!sedesList.length)return;
    let live=true;void loadVisit(id,()=>live);
    return()=>{live=false;};
  },[sedesList]);
  const assertFirstVisitReady=()=>{
    if(!isEditMode&&new URLSearchParams(window.location.search).has('primeraCita')){
      if(!firstVisit||firstVisitLoading||firstVisitError)throw new Error(firstVisitError||'Espera a que se cargue la primera cita.');
      if(formData.sede_id!==firstVisit.sede_id)throw new Error('El contrato debe conservar la sede de la primera cita.');
    }
    if(!isEditMode&&!aliadoModo.tiene){
      if(!firstVisit||firstVisitLoading)throw new Error('Busca la visita de la clienta o registra la vitrina antes de crear el contrato.');
      if(formData.sede_id!==firstVisit.sede_id)throw new Error('El contrato debe conservar la sede de la visita.');
    }
  };

  // -- Helper de UX: Confirmación al Salir --
  const isFormDirty = () => {
    return !!(
      formData.numero_factura ||
      formData.cliente_nombre ||
      formData.cliente_documento ||
      formData.whatsapp ||
      vestidos[0].referencia ||
      bloqueoEspecial.referencia ||
      bloqueoEspecial.fecha ||
      fechasBloqueoEspecial.some(Boolean) ||
      formData.valor_total
    );
  };

  const handleBack = () => {
    if (isFormDirty()) {
      if (window.confirm('⚠️ ¿Seguro que quieres salir? Tienes datos ingresados y se perderán si no los has guardado.')) {
        router.push('/dashboard');
      }
    } else {
      router.push('/dashboard');
    }
  };

  // -- Efectos --

  useEffect(() => {
    const fetchSedesYAsesoras = async () => {
      try {
        const { data: { user } } = await supabase.auth.getUser();

        let userProfile = null;
        void cargarListas();
        let sedesPropias: string[] = [];
        if (user) {
          const { data: us } = await supabase.from('usuario_sedes').select('sede_id').eq('usuario_id', user.id).eq('activo', true);
          sedesPropias = (us || []).map(x => x.sede_id);
          const { data: pData } = await supabase
            .from('profiles')
            .select('id, email, rol, nombre, sede_id')
            .eq('id', user.id)
            .maybeSingle();
          userProfile = pData;
          if (pData?.rol) setUserRole(pData.rol);
          // Administración y contabilidad ven todas las sedes.
          if (['admin', 'contabilidad'].includes(String(pData?.rol || '').toLowerCase())) sedesPropias = [];
          setMisSedes(sedesPropias);
          void supabase.rpc('mis_permisos').then(({ data }) => setPuedeCorregirValores(Array.isArray(data) && data.includes('contratos.corregir_valores_iniciales')));
        }

        const { data: sedes, error } = await supabase.from('sedes').select('*').eq('activo', true).order('nombre');
        if (!error && sedes) {
          setSedesList(sedes);

          // Auto-seleccionamos la sede si el perfil la tiene
          const editingFromUrl = new URLSearchParams(window.location.search).has('editar');
          const sedePorDefecto = sedesPropias.length === 1 ? sedesPropias[0] : sedesPropias.length === 0 ? userProfile?.sede_id : null;
          if (sedePorDefecto && !editingFromUrl) {
            const mySede = sedes.find(s => s.id === sedePorDefecto);
            if (mySede) {
              setFormData(prev => ({ ...prev, sede_id: mySede.id, sede: mySede.nombre }));
            }
          }
        }

        const { data: catAsesoras, error: aError } = await supabase.from('asesoras').select('*, sedes(nombre)').eq('activo', true).eq('aparece_como_vendedora', true).order('nombre_completo');
        if (aError) {
          console.error('[DATABASE ERROR] Asesoras:', aError.message, aError.details);
        } else if (catAsesoras) {
          setAsesorasList(catAsesoras);
          // The signed-in person is the advisor when they appear as a seller.
          const mine = user ? catAsesoras.find(a => a.profile_id === user.id) : null;
          if (mine && !new URLSearchParams(window.location.search).has('editar')) setFormData(prev => prev.asesora_id ? prev : ({ ...prev, asesora_id: mine.id, asesora: mine.nombre_completo }));
        }

      } catch (err: any) {
        console.error('Error cargando catálogos:', err?.message || err);
      }
    };
    fetchSedesYAsesoras();
  }, []);

  // -- Carga del contrato existente en la MISMA pantalla de creación --
  useEffect(() => {
    if (!editingContractId) return;

    const loadExistingContract = async () => {
      setLoadingEditContract(true);
      try {
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user) throw new Error('Debes iniciar sesión nuevamente.');

        const { data: profile, error: profileError } = await supabase
          .from('profiles')
          .select('rol, rol_id, activo')
          .eq('id', user.id)
          .single();
        const { data: perms } = await supabase.rpc('mis_permisos');

        if (profileError || !profile || profile.activo === false || !canEditSavedRecords({...profile,id:user.id}, perms as string[] | null)) {
          toast.error('Solo un administrador puede editar un contrato pactado.');
          router.replace('/dashboard');
          return;
        }

        setUserRole(profile.rol);

        const { data: contract, error } = await supabase
          .from('contratos')
          .select(`
            *,
            items:contrato_items_vestidos(
              id, vestido_id, tipo_uso, tipo, observaciones, valor,
              vestido:vestidos(id,codigo,nombre,estado,sede_actual_id)
            ),
            arreglos!arreglos_contrato_id_fkey(*)
          `)
          .eq('id', editingContractId)
          .single();

        if (error || !contract) throw error || new Error('Contrato no encontrado.');

        setEditingContractNumber(contract.numero_contrato || '');
        setEditingContractState(contract.estado || '');
        setEditingSnapshot(contract);

        setFormData({
          numero_factura: contract.numero_factura || '',
          fecha_elaboracion: String(contract.fecha_elaboracion || '').slice(0, 10),
          sede: contract.sede || '',
          sede_id: contract.sede_id || '',
          asesora: contract.asesora || '',
          asesora_id: contract.asesora_id || '',
          cliente_nombre: contract.cliente_nombre || '',
          cliente_documento: contract.cliente_documento || '',
          whatsapp: contract.cliente_whatsapp || '',
          cliente_email: contract.cliente_email || '',
          direccion: contract.cliente_direccion || '',
          ciudad: contract.ciudad || '',
          quinceanera_name: contract.quinceanera_name || '',
          tipo_evento: contract.tipo_evento || 'Evento',
          fecha_evento: contract.fecha_evento || '',
          fecha_fotografia: contract.fecha_pre_xv || '',
          fecha_maquillaje: contract.fecha_maquillaje ? String(contract.fecha_maquillaje).slice(0,10) : '',
          incluye_retablo: false,
          incluye_book: false,
          cita_medidas: contract.fecha_cita_medidas || '',
          por_agendar: !contract.fecha_cita_medidas || !contract.fecha_prueba_final || !contract.fecha_entrega_envio,
          prueba_final: contract.fecha_prueba_final || '',
          hora_cita_medidas: String(contract.hora_cita_medidas || '').slice(0, 5),
          hora_prueba_final: String(contract.hora_prueba_final || '').slice(0, 5),
          fecha_entrega: contract.fecha_entrega_envio || '',
          tipo_entrega: contract.tipo_entrega || 'Local',
          valor_total: contract.valor_total == null ? '' : String(contract.valor_total),
          servicios_adicionales: '',
          anticipo: contract.anticipo == null ? '' : String(contract.anticipo),
          valor_deposito: contract.valor_deposito == null ? '' : String(contract.valor_deposito),
          deposito_banco: contract.banco_deposito || '',
          deposito_medio: contract.medio_deposito || '',
          deposito_tipo_cuenta: contract.tipo_cuenta_deposito || '',
          deposito_numero: contract.numero_cuenta_deposito || '',
          deposito_titular: contract.titular_cuenta_deposito || '',
          tipo_documento_cliente: contract.tipo_documento_cliente || 'CC',
          tipo_documento_titular: contract.tipo_documento_titular || 'CC',
          documento_titular: contract.documento_titular || '',
          autoriza_uso_imagen: Boolean(contract.autoriza_uso_imagen)
        });
        // Saved concepts are part of the stored total: the base shows the rest so nothing is counted twice.
        void leerConceptosContrato(contract.id).then(l => { if (!l.length) return; const t = totalConceptos(l); setConceptosLineas(l);
          setFormData(prev => ({ ...prev, servicios_adicionales: String(t), valor_total: String(Math.max(0, Number(contract.valor_total || 0) - t)) })); });
        if (contract.tiene_aliado && contract.aliado_id) {
          const d = contract.aliado_datos || {};
          const { data: cl } = contract.aliado_clienta_id ? await supabase.from('aliado_clientas').select('*').eq('id', contract.aliado_clienta_id).maybeSingle() : { data: null };
          setAliadoModo({ tiene: true, aliado: { id: contract.aliado_id, nombre: d.nombre || '', cedula: d.cedula || '', codigo: d.codigo || null, celular: d.celular || '', correo: d.correo || '', direccion: d.direccion || '', tipo: d.tipo || '' }, clienta: cl, categoria: contract.categoria_aliado || cl?.categoria || '' });
        }

        setPrexv({
          prexv_componentes: contract.prexv_componentes || [],
          prexv_fotografo: contract.prexv_fotografo || '',
          prexv_maquilladora: contract.prexv_maquilladora || '',
          prexv_locacion: contract.prexv_locacion || '',
          prexv_fotografo_agendado: Boolean(contract.prexv_fotografo_agendado),
          prexv_maquilladora_agendada: Boolean(contract.prexv_maquilladora_agendada),
          prexv_locacion_confirmada: Boolean(contract.prexv_locacion_confirmada),
          fecha_pre_xv: contract.fecha_pre_xv || null,
          fecha_fotografia: contract.fecha_fotografia || null,
          fecha_maquillaje: contract.fecha_maquillaje || null,
          tipo_evento: contract.tipo_evento || null
        });

        const contractItems = Array.isArray(contract.items) ? contract.items : [];
        setVestidos(
          contractItems.length
            ? contractItems.map((item: any) => ({
                vestido_id: item.vestido_id || item.vestido?.id || null,
                referencia: item.vestido?.codigo || '',
                tipo: item.tipo_uso || item.tipo || 'XV',
                observaciones: item.observaciones || '',
                valor: item.valor != null ? String(item.valor) : ''
              }))
            : [{
                vestido_id: contract.vestido_id || null,
                referencia: '',
                tipo: 'XV',
                observaciones: contract.observaciones_vestido || ''
              }]
        );

        setAccesoriosSeleccionados(Array.isArray(contract.accesorios) ? contract.accesorios : []);
        setMetodosPago(Array.isArray(contract.metodos_pago) ? contract.metodos_pago : []);
        setFechasBloqueoEspecial(Array.isArray(contract.fechas_bloqueo_especial) ? contract.fechas_bloqueo_especial : []);
        setBloqueoEspecial({
          vestido_id: contract.bloqueo_especial_vestido_id || null,
          referencia: contract.bloqueo_especial_referencia || '',
          fecha: contract.bloqueo_especial_fecha || ''
        });

        setArreglos(
          Array.isArray(contract.arreglos)
            ? contract.arreglos.map((a: any) => ({
                tipo: a.tipo_arreglo || a.tipo || '',
                cm: a.centimetros || a.cm || '',
                precio: a.precio == null ? '' : String(a.precio)
              }))
            : []
        );

      } catch (err: any) {
        console.error('Error cargando contrato para edición:', err);
        toast.error(err?.message || 'No se pudo cargar el contrato para edición.');
        router.replace('/dashboard');
      } finally {
        setLoadingEditContract(false);
      }
    };

    void loadExistingContract();
  }, [editingContractId, router]);

  // -- Fetch Vestidos Dinámico por Sede --
  useEffect(() => {
    if (!formData.sede_id) {
      setVestidosMaestro([]);
      setLoadingVestidos(false);
      return;
    }

    const fetchVestidosSede = async () => {
      setLoadingVestidos(true);
      try {
        const selectedSedeId = formData.sede_id;
        console.log('Filtrando vestidos activos globally para Typeahead de Sede:', selectedSedeId);

        // Buscador global de emergencia para contratos
        // Only dresses whose CURRENT sede is the contract sede (sede_actual_id); sold, retired or archived ones are excluded.
        if (!selectedSedeId) { setVestidosMaestro([]); return; }
        const { data: rows, error } = await supabase
          .from('vestidos')
          .select('*, stock_total, precio_sugerido')
          .eq('sede_actual_id', selectedSedeId)
          .eq('archivado', false);
        const sedeNombre = sedesList.find(s => s.id === selectedSedeId)?.nombre || formData.sede;
        const data = (rows || []).filter(v => !/vendid|baja/i.test(String(v.estado || ''))).map(v => ({ ...v, sedes: { nombre: sedeNombre } }));

        if (error) {
          console.error('[DATABASE ERROR] Vestidos:', error.message, error.details);
          throw error;
        }

        console.log('Vestidos encontrados para esta sede:', data?.length || 0);
        setVestidosMaestro(data || []);
      } catch (err: any) {
        console.error('[CRASH] fetchVestidosSede:', err?.message || err);
        setVestidosMaestro([]);
      } finally {
        console.log('[DEBUG] Finalizando carga de vestidos');
        setLoadingVestidos(false);
      }
    };

    fetchVestidosSede();
  }, [formData.sede_id]);

  // -- Cascading Filter for Asesoras --
  useEffect(() => {
    if (formData.sede_id && asesorasList.length > 0) {
      console.log("[DEBUG CONTRATO] Sede Seleccionada ID:", formData.sede_id, "Primer asesora sede_id:", asesorasList[0]?.sede_id);
      const filtered = asesorasList.filter(a => a.sede_id === formData.sede_id);
      setAsesorasFiltradas(filtered);
      // Reset asesora if not in filtered list anymore
      if (formData.asesora_id && !filtered.find(a => a.id === formData.asesora_id)) {
        setFormData(prev => ({ ...prev, asesora_id: '', asesora: '' }));
      }
    } else if (!formData.sede_id) {
      setAsesorasFiltradas([]);
    }
  }, [formData.sede_id, asesorasList]);

  // -- Lógica de Disponibilidad Dinámica --
  // -- Helper de Lógica de Disponibilidad Inteligente --
  const parseSafeDate = (dateStr: string) => {
    if (!dateStr || !dateStr.includes('-')) return new Date().getTime();
    const [y, m, d] = dateStr.split('T')[0].split('-');
    return new Date(parseInt(y), parseInt(m) - 1, parseInt(d), 12, 0, 0).getTime();
  };

  const getMaintenanceDays = (tipoEvento: string) => {
    return (tipoEvento === 'PreXV' || tipoEvento === 'PREXV' || tipoEvento === 'Fotografía') ? 2 : 5;
  };

  const calculateDisponibilidadReal = (fechaEntrega: string, tipoEvento: string) => {
    if (!fechaEntrega) return null;
    const date = new Date(fechaEntrega);
    date.setDate(date.getDate() + getMaintenanceDays(tipoEvento));
    return date.toISOString().split('T')[0];
  };

  const getZoneSeverity = (pointTime: number, baseTime: number, tipoEvento?: string) => {
    const diffDays = Math.abs(Math.round((pointTime - baseTime) / (24 * 60 * 60 * 1000)));
    const diasRequeridos = (tipoEvento === 'PreXV' || tipoEvento === 'Fotografía') ? 2 : 5;

    if (diffDays < diasRequeridos) return 'red'; // Bloqueo Total
    if (diffDays <= (diasRequeridos === 2 ? 4 : 10)) return 'yellow'; // Zona de Permiso

    return null;
  };

  useEffect(() => {
    if (!formData.sede_id) return;
    if (!formData.fecha_evento && !formData.fecha_fotografia) {
      setBusyVestidoIds(new Set());
      return;
    }

    const checkAllAvailability = async () => {
      try {
        const requestedDates: Array<{ date: string; type: string }> = [];
        const mainType = formData.tipo_evento === 'PreXV' ? 'PreXV' : 'Evento';
        if (formData.fecha_evento) requestedDates.push({ date: formData.fecha_evento, type: mainType });
        if (formData.fecha_fotografia) requestedDates.push({ date: formData.fecha_fotografia, type: 'PreXV' });

        if (requestedDates.length === 0) return;

        // Every reservation, in pages of 1000: a single read is cut at 1000 rows and would hide reserved dresses.
        const { data, error } = await todasLasFilas(() => {
          let availabilityQuery = supabase
            .from('contrato_items_vestidos')
            .select('vestido_id, vestidos!inner(stock_total, estado), contratos!inner(id, numero_contrato, fecha_evento, fecha_pre_xv, fechas_bloqueo_especial, tipo_evento, tipo_entrega, estado, fecha_entrega_envio, fecha_disponibilidad_real)')
            .not('contratos.estado', 'in', '("cancelado","rechazado","CANCELADO","RECHAZADO","borrador","BORRADOR")');
          if (editingContractId) availabilityQuery = availabilityQuery.neq('contrato_id', editingContractId);
          return availabilityQuery.order('id');
        });

        if (error) {
          console.error('[CRASH] Error en checkAllAvailability:', error);
          throw error;
        }

        let specialLocksQuery = supabase
          .from('contratos')
          .select('id, numero_contrato, bloqueo_especial_vestido_id, bloqueo_especial_referencia, bloqueo_especial_fecha, estado')
          .not('estado', 'in', '("cancelado","anulado","rechazado","CANCELADO","ANULADO","RECHAZADO")')
          .not('bloqueo_especial_vestido_id', 'is', null)
          .not('bloqueo_especial_fecha', 'is', null);

        if (editingContractId) specialLocksQuery = specialLocksQuery.neq('id', editingContractId);

        const { data: specialLocks, error: specialLocksError } = await specialLocksQuery;

        if (specialLocksError) {
          console.error('[CRASH] Error consultando bloqueos especiales:', specialLocksError);
          throw specialLocksError;
        }

        // Mapa de conteo de conflictos por ID de vestido
        const conflictCounts: Record<string, number> = {};
        const stockTable: Record<string, number> = {};

        (data as any[]).forEach(item => {
          const c = item.contratos;
          const vInfo = item.vestidos;
          const vId = item.vestido_id;

          if (!stockTable[vId]) stockTable[vId] = vInfo?.stock_total || 1;

          const otherDates: Array<{ date: string; type: string }> = [];
          const mainType = c.tipo_evento === 'PreXV' ? 'PreXV' : 'Evento';
          if (c.fecha_evento) otherDates.push({ date: c.fecha_evento, type: mainType });

          const mDays = getMaintenanceDays(c.tipo_evento);
          const deliveryTime = c.fecha_entrega_envio ? parseSafeDate(c.fecha_entrega_envio) : null;
          const returnTime = deliveryTime ? deliveryTime + (mDays * 24 * 60 * 60 * 1000) : null;

          // NUEVO: Regla 2 días post Pre-XV
          const preXvBlockStart = c.fecha_pre_xv ? parseSafeDate(c.fecha_pre_xv) : null;
          const preXvBlockEnd = preXvBlockStart ? preXvBlockStart + (2 * 24 * 60 * 60 * 1000) : null;
          const isDisponible = vInfo?.estado === 'Disponible';
          const now = new Date().getTime();
          const isPreXvLiberado = isDisponible && preXvBlockEnd && now > preXvBlockEnd;

          let hasLocalConflict = false;

          const fechasEspeciales = Array.isArray(c.fechas_bloqueo_especial) ? c.fechas_bloqueo_especial : [];

          for (const myD of requestedDates) {
            const tReq = parseSafeDate(myD.date);

            if (fechasEspeciales.includes(myD.date)) {
              hasLocalConflict = true;
              break;
            }

            // BLOQUEO PRE-XV STRICTO
            if (preXvBlockStart && preXvBlockEnd && !isPreXvLiberado) {
              if (tReq >= preXvBlockStart && tReq < preXvBlockEnd) {
                hasLocalConflict = true;
                break;
              }
            }

            // BLOQUEO POR DISPONIBILIDAD REAL (Mantenimiento)
            if (c.fecha_disponibilidad_real) {
              const tRelease = parseSafeDate(c.fecha_disponibilidad_real);
              if (tReq < tRelease && tReq >= (deliveryTime || (parseSafeDate(c.fecha_evento) - (2 * 24 * 60 * 60 * 1000)))) {
                hasLocalConflict = true;
                break;
              }
            }

            // CHECK 1: "Vestido en Evento" - El vestido está fuera de tienda
            if (deliveryTime && returnTime && tReq >= deliveryTime && tReq <= returnTime) {
              hasLocalConflict = true;
              break;
            }

            // CHECK 2: Standard point-to-point check (Solo para Eventos)
            for (const otherD of otherDates) {
              const tExt = new Date(otherD.date).getTime();
              const s = getZoneSeverity(tReq, tExt, otherD.type);
              if (s === 'red' || (tReq === tExt)) {
                hasLocalConflict = true;
                break;
              }
            }
            if (hasLocalConflict) break;
          }

          if (hasLocalConflict) {
            conflictCounts[vId] = (conflictCounts[vId] || 0) + 1;
          }
        });

        (specialLocks || []).forEach((lock: any) => {
          const vId = lock.bloqueo_especial_vestido_id;
          const lockTime = parseSafeDate(lock.bloqueo_especial_fecha);
          const conflictsRequestedDate = requestedDates.some(rd => parseSafeDate(rd.date) === lockTime);

          if (vId && conflictsRequestedDate) {
            conflictCounts[vId] = (conflictCounts[vId] || 0) + 1;
          }
        });

        const busyIds = new Set<string>();
        Object.keys(conflictCounts).forEach(id => {
          if (conflictCounts[id] >= stockTable[id]) {
            busyIds.add(id);
          }
        });

        // Determinamos severidad basada en hallazgos globales
        const currentSeverity = busyIds.size > 0 ? 'red' : null;
        const cType = busyIds.size > 0 ? 'logistica' : null;

        if (currentSeverity) {
          setConflictSeverity(currentSeverity);
          setConflictType(cType);
        } else {
          setConflictSeverity(null);
          setConflictType(null);
        }
        setBusyVestidoIds(busyIds);
      } catch (err) {
        console.error('Error calculando disponibilidad:', err);
      }
    };

    checkAllAvailability();
  }, [formData.fecha_evento, formData.fecha_fotografia, formData.fecha_entrega, formData.tipo_evento, formData.tipo_entrega, formData.sede_id, editingContractId]);

  // -- "Freno de Mano": Limpieza Automática por Conflicto --
  useEffect(() => {
    if (busyVestidoIds.size > 0 && vestidos.length > 0) {
      vestidos.forEach((v, idx) => {
        if (v.vestido_id && busyVestidoIds.has(v.vestido_id)) {
          // Si es RED, limpiamos siempre y mostramos el modal rojo
          if (conflictSeverity === 'red') {
            setConflictDressCode(v.referencia || 'Seleccionado');
            setShowConflictModal(true);
            updateVestidoMulti(idx, { vestido_id: null, referencia: '' });
          } else {
            // Si es YELLOW, mostramos el modal de excepción pero NO limpiamos aún
            setConflictDressCode(v.referencia || 'Seleccionado');
            setShowYellowModal(true);
          }
        }
      });
    }
  }, [busyVestidoIds, conflictSeverity]);

  useEffect(() => {
    // Calculo dinámico de finanzas
    const valorAlquiler = parseFloat(formData.valor_total.toString().replace(/[^0-9.-]+/g, "")) || 0;
    const anticipo = parseFloat(formData.anticipo.toString().replace(/[^0-9.-]+/g, "")) || 0;
    const serviciosExtra = parseFloat(formData.servicios_adicionales.toString().replace(/[^0-9.-]+/g, "")) || 0;

    const sumArreglos = arreglos.reduce((acc, curr) => acc + (parseFloat(curr.precio.toString().replace(/[^0-9.-]+/g, "")) || 0), 0);
    setTotalArreglos(sumArreglos);

    // Saldo Final Real = Valor Alquiler Base + Servicios Extra + Costo Arreglos - Abono Inicial
    const nuevoSaldo = saldoContrato({ valor_total: Math.max(0, valorAlquiler - descuentoAliado - descuentoPromo) + serviciosExtra, total_arreglos: sumArreglos, anticipo });
    setSaldoCalc(Math.max(0, nuevoSaldo));
  }, [formData.valor_total, formData.servicios_adicionales, formData.anticipo, arreglos, descuentoAliado, descuentoPromo]);



  // -- Manejadores --

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target;
    if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData(prev => ({ ...prev, [name]: checked }));
    } else {
      setFormData(prev => ({ ...prev, [name]: value }));
    }
  };

  const handleCheckboxArray = (
    item: string,
    list: string[],
    setList: React.Dispatch<React.SetStateAction<string[]>>
  ) => {
    if (list.includes(item)) {
      setList(list.filter(i => i !== item));
    } else {
      setList([...list, item]);
    }
  };

  const addArreglo = () => setArreglos([...arreglos, { tipo: '', cm: '', precio: '' }]);
  const removeArreglo = (idx: number) => setArreglos(arreglos.filter((_, i) => i !== idx));
  const updateArreglo = (idx: number, field: string, value: string) => {
    const updated = [...arreglos];
    updated[idx] = { ...updated[idx], [field]: value };
    setArreglos(updated);
  };

  const depositoSugerido = useMemo(() => contractSuggestedDeposit(vestidos.filter(v => v.vestido_id).map(v => {
    const row = vestidosMaestro.find(m => m.id === v.vestido_id);
    return { categoria: clasificaciones.find(c => c.id === row?.clasificacion_id)?.nombre ?? null, precio: row?.precio_sugerido };
  })), [vestidos, vestidosMaestro, clasificaciones]);
  // Gala and bridal dresses never have a PRE-XV session: the event type is fixed to «Evento» and the PRE-XV fields are hidden.
  const sinPrexv = useMemo(() => {
    const usados = vestidos.filter(v => v.vestido_id || v.referencia.trim());
    return usados.length > 0 && usados.every(v => {
      const clase = clasificaciones.find(c => c.id === vestidosMaestro.find(m => m.id === v.vestido_id)?.clasificacion_id)?.nombre || '';
      return ['Gala', 'Novia'].includes(v.tipo) || /gala|novia|nupcial/i.test(clase);
    });
  }, [vestidos, vestidosMaestro, clasificaciones]);
  useEffect(() => {
    if (!sinPrexv) return;
    if (formData.tipo_evento !== 'Evento' || formData.fecha_fotografia) setFormData(prev => ({ ...prev, tipo_evento: 'Evento', fecha_fotografia: '' }));
    if (prexv.prexv_componentes?.length) setPrexv(prev => ({ ...prev, prexv_componentes: [] }));
  }, [sinPrexv, formData.tipo_evento, formData.fecha_fotografia, prexv.prexv_componentes]);
  const addVestido = () => setVestidos([...vestidos, { vestido_id: null, referencia: '', tipo: 'XV', observaciones: '', valor: '' }]);
  // Value of each dress when there are several (XV + cambio…): Siigo invoices each one with its own value instead of equal parts.
  const valorDe = (v?: { valor?: string }) => parseFloat(String(v?.valor ?? '').replace(/[^0-9.-]+/g, '')) || 0;
  const valoresVestidosError = () => {
    if (vestidos.length < 2) return null;
    const vals = vestidos.map(valorDe);
    if (isEditMode && vals.every(x => x === 0)) return null;
    if (vals.some(x => x <= 0)) return 'Escribe el valor de cada vestido (por ejemplo el de XV y el de cambio): así sale cada uno en la factura de Siigo.';
    const suma = vals.reduce((a, b) => a + b, 0);
    if (suma !== valorAlquilerNum) return `Los valores de los vestidos suman $${suma.toLocaleString('es-CO')} y el Valor Alquiler Base es $${valorAlquilerNum.toLocaleString('es-CO')}: deben ser iguales.`;
    return null;
  };
  const removeVestido = (idx: number) => setVestidos(vestidos.filter((_, i) => i !== idx));
  const updateVestido = (idx: number, field: string, value: any) => {
    setVestidos(prev => {
      const updated = [...prev];
      updated[idx] = { ...updated[idx], [field]: value };
      return updated;
    });
  };

  const updateVestidoMulti = (idx: number, updates: Record<string, any>) => {
    setVestidos(prev => {
      const updated = [...prev];
      updated[idx] = { ...updated[idx], ...updates };
      return updated;
    });
  };

  const resolveVestidoIds = async (vestidosList: any[]) => {
    const resolved: {
      idx: number;
      id: string;
      referencia: string;
      tipo: string;
      observaciones: string;
      stock_total: number;
      sede_actual_id: string;
      sede_nombre: string;
      estado: string;
    }[] = [];
    const fichas: { id: string; codigo: string; faltan: string[] }[] = [];

    const previos = new Set<string>(((editingSnapshot?.items || []) as { vestido_id: unknown }[]).map(i => String(i.vestido_id)));
    const sinPiezas: string[] = [];
    for (let i = 0; i < vestidosList.length; i++) {
      const v = vestidosList[i];
      if (!v.referencia.trim()) continue;
      const codigoUpper = v.referencia.trim().toUpperCase();

      let query = supabase
        .from('vestidos')
        .select('id, codigo, nombre, estado, sede_actual_id, stock_total, precio_sugerido, para_alquiler, clasificacion_id, talla, color, foto_frente, foto_espalda, foto_detalle, piezas, sedes(nombre)')
        .eq('archivado', false);

      if (v.vestido_id) {
        query = query.eq('id', v.vestido_id);
      } else {
        query = query.or(`codigo.ilike.%${codigoUpper}%,nombre.ilike.%${codigoUpper}%`);
      }

      const { data: existingList, error } = await query.limit(1);

      if (error) {
        console.error('Error Supabase Vestidos:', error);
      }

      const existing = existingList && existingList.length > 0 ? existingList[0] : null;

      if (existing && existing.id) {
        if (isRetiredDress(existing.estado)) {
          throw new Error(`❌ El vestido ${codigoUpper} no está disponible (Estado: ${existing.estado})`);
        }
        // Checked before saving so a sale-only dress never leaves a contract half created.
        if (existing.para_alquiler === false) {
          throw new Error(`❌ El vestido ${existing.codigo} está marcado solo para venta. En Inventario › Editar todo marca «Alquiler» y escribe su precio de alquiler, y vuelve a guardar.`);
        }

        // TRASLADO DE INVENTARIO: Actualizar sede si es diferente
        // A dress already in this contract is not re-checked: it may have moved to another store after it was rented (e.g. a later transfer).
        if (existing.sede_actual_id !== formData.sede_id && !previos.has(String(existing.id))) {
          const sedeActualNombre = (existing.sedes as any)?.nombre || 'otra sede';
          throw new Error(`❌ El vestido ${existing.codigo} existe pero está ubicado en ${sedeActualNombre}. Por favor, realiza el traslado logístico físico primero o autoriza el movimiento.`);
        }

        resolved.push({
          idx: i,
          id: existing.id,
          referencia: existing.codigo || codigoUpper,
          tipo: v.tipo,
          observaciones: v.observaciones,
          stock_total: existing.stock_total || 1,
          sede_actual_id: formData.sede_id, 
          sede_nombre: formData.sede,
          estado: existing.estado 
        });
        fichas.push({ id: String(existing.id), codigo: existing.codigo || codigoUpper, faltan: fichaFaltantes(existing) });
        // Kit de piezas (29/12/2026): aviso (no bloqueo) mientras las sedes registran las piezas de su inventario.
        if ((existing as { piezas?: unknown }).piezas == null && !previos.has(String(existing.id))) sinPiezas.push(existing.codigo || codigoUpper);
      } else {
        throw new Error(`❌ El vestido '${codigoUpper}' no se encontró en el inventario global. Verifica si el código o nombre es correcto.`);
      }
    }
    if (sinPiezas.length) toast.warning(`Registra las piezas de ${sinPiezas.join(', ')} en Inventario › Editar vestido (mangas, moño, guantes, collar… o «No lleva piezas sueltas»): sin eso no se podrá entregar.`, { duration: 12000 });
    // Complete record: warning until the deadline, then only with an administration exception. Dresses already in the contract are not re-checked.
    const incompletos = fichas.filter(f => !previos.has(f.id) && f.faltan.length);
    if (incompletos.length) {
      const detalle = (l: typeof incompletos) => l.map(f => `${f.codigo}: falta ${f.faltan.join(', ')}`).join(' · ');
      if (!fichaBloquea()) toast.warning(`Ficha incompleta — ${detalle(incompletos)}. Desde el ${plazoTexto()} no se podrá contratar sin completarla en Inventario.`, { duration: 12000 });
      else {
        const { data: exc } = await supabase.from('vestido_excepciones_ficha').select('vestido_id').in('vestido_id', incompletos.map(f => f.id)).gt('vence', new Date().toISOString());
        const autorizados = new Set(((exc || []) as { vestido_id: unknown }[]).map(e => String(e.vestido_id)));
        const bloqueados = incompletos.filter(f => !autorizados.has(f.id));
        if (bloqueados.length) throw new Error(`❌ Completa la ficha en Inventario antes de contratar — ${detalle(bloqueados)}. Si es urgente, administración puede autorizar una excepción desde la ficha del vestido.`);
      }
    }
    return resolved;
  };

  const resolveBloqueoEspecial = async () => {
    const referencia = bloqueoEspecial.referencia.trim().toUpperCase();
    const fecha = bloqueoEspecial.fecha;

    if (!referencia && !fecha) return null;

    if (!referencia || !fecha) {
      throw new Error('⚠️ En Bloqueo fechas especiales debes indicar la referencia y la fecha por bloquear.');
    }

    let query = supabase
      .from('vestidos')
      .select('id, codigo, nombre, estado, sede_actual_id, stock_total, sedes(nombre)')
      .eq('archivado', false);

    if (bloqueoEspecial.vestido_id) {
      query = query.eq('id', bloqueoEspecial.vestido_id);
    } else {
      query = query.ilike('codigo', referencia);
    }

    const { data, error } = await query.limit(1);
    if (error) throw error;

    const vestido = data && data.length > 0 ? data[0] : null;
    if (!vestido?.id) {
      throw new Error(`❌ La referencia '${referencia}' del bloqueo especial no existe en el inventario.`);
    }

    if (isRetiredDress(vestido.estado)) {
      throw new Error(`❌ La referencia ${vestido.codigo} está dada de baja y no puede bloquearse.`);
    }

    if (vestido.sede_actual_id !== formData.sede_id) {
      const sedeActualNombre = (vestido.sedes as any)?.nombre || 'otra sede';
      throw new Error(`❌ La referencia ${vestido.codigo} del bloqueo especial está ubicada en ${sedeActualNombre}. Realiza primero el traslado logístico.`);
    }

    return {
      id: vestido.id,
      referencia: vestido.codigo || referencia,
      fecha,
      stock_total: vestido.stock_total || 1
    };
  };

  const checkInventory = async (resolvedVestidos: any[], currentContractId?: string | null, specialBlock?: any) => {
    const dates = Array.from(new Set(fechasBloqueoEspecial.filter(Boolean)));
    if (dates.length !== fechasBloqueoEspecial.filter(Boolean).length) {
      toast.error('No puedes repetir la misma fecha especial dentro del contrato.');
      return false;
    }
    const proposed = generateBlockedRanges([{
      id: currentContractId || 'nuevo',
      numero_contrato: editingContractNumber || 'Nuevo',
      estado: 'firmado',
      tipo_evento: formData.tipo_evento,
      fecha_evento: formData.fecha_evento,
      fecha_pre_xv: formData.fecha_fotografia,
      fechas_bloqueo_especial: dates
    }]);
    const dressIds = Array.from(new Set<string>([
      ...resolvedVestidos.map((v: any) => v.id).filter(Boolean),
      specialBlock?.id
    ].filter(Boolean)));
    if (!dressIds.length) return true;
    for (const id of dressIds) {
      const [{ data: items, error: itemError }, { data: legacy, error: legacyError },
        { data: special, error: specialError }] = await Promise.all([
        supabase.from('contrato_items_vestidos')
          .select('vestido_id,contratos!inner(id,numero_contrato,cliente_nombre,estado,tipo_evento,fecha_evento,fecha_pre_xv,fechas_bloqueo_especial)')
          .eq('vestido_id', id),
        supabase.from('contratos')
          .select('id,numero_contrato,cliente_nombre,estado,tipo_evento,fecha_evento,fecha_pre_xv,fechas_bloqueo_especial')
          .eq('vestido_id', id),
        supabase.from('contratos')
          .select('id,numero_contrato,cliente_nombre,estado,bloqueo_especial_fecha,bloqueo_especial_vestido_id')
          .eq('bloqueo_especial_vestido_id', id).not('bloqueo_especial_fecha', 'is', null)
      ]);
      if (itemError || legacyError || specialError) {
        toast.error('No se pudo verificar la disponibilidad del vestido.');
        return false;
      }
      const others = [...(items || []), ...(legacy || []), ...(special || [])]
        .filter((row: any) => (row.contratos || row).id !== currentContractId);
      const blocks = generateBlockedRanges(others);
      const requested = [...proposed];
      if (specialBlock?.id === id && specialBlock.fecha) {
        requested.push(...generateBlockedRanges([{
          id: currentContractId || 'nuevo-especial',
          numero_contrato: editingContractNumber || 'Nuevo',
          estado: 'firmado', bloqueo_especial_fecha: specialBlock.fecha,
          bloqueo_especial_vestido_id: id
        }]));
      }
      const dress = resolvedVestidos.find((v: any) => v.id === id);
      const capacity = Math.max(1, Number(dress?.stock_total || specialBlock?.stock_total || 1));
      for (const wanted of requested) {
        const conflicting = new Set(blocks.filter(block => rangesOverlap(wanted, block)).map(block => block.contractNumber));
        if (conflicting.size >= capacity) {
          toast.error(`El vestido ${dress?.referencia || specialBlock?.referencia || id} está reservado en esas fechas por el contrato ${[...conflicting].join(', ')}.`);
          return false;
        }
      }
    }
    return true;
  };

  const handleSolicitarAutorizacion = async () => {
    if (isEditMode) {
      toast.error('En modo edición no se crea una solicitud nueva. Ajusta las fechas o guarda el contrato existente.');
      return;
    }
    if (!formData.fecha_elaboracion) { toast.error('Elige la fecha de elaboración en el calendario.'); document.querySelector<HTMLInputElement>('[name="fecha_elaboracion"]')?.focus(); return; }
    let depositoInicial: number;
    try { depositoInicial = initialDepositAmount(formData.valor_deposito); }
    catch { toast.error('El depósito debe ser un valor válido mayor o igual a cero.'); return; }
    let numeroFactura: string;
    try {
      numeroFactura = requireInvoice(formData.numero_factura);
    } catch {
      toast.error(INVOICE_REQUIRED_MESSAGE);
      document.getElementById('numero_factura')?.focus();
      return;
    }
    const errorRetabloSolicitud = retabloError(retablo);
    if (errorRetabloSolicitud) { toast.error(errorRetabloSolicitud); return; }
    const errorAliadoModo = aliadoModoError();
    if (errorAliadoModo) { toast.error(errorAliadoModo); return; }
    const errorValores = valoresVestidosError();
    if (errorValores) { toast.error(errorValores); return; }
    setIsSubmittingException(true);
    try {
      // 1. Resolver IDs de vestidos primero
      const resolved = await resolveVestidoIds(vestidos);
      if (!resolved || resolved.length === 0) {
        toast.error('No se pudieron resolver los vestidos del contrato.');
        return;
      }

      const resolvedSpecialBlock = await resolveBloqueoEspecial();
      if (!(await checkInventory(resolved, null, resolvedSpecialBlock))) return;

      // 2. Crear contrato con estado 'pendiente_admin'
      const prefixMap: Record<string, string> = {
        'Villavicencio': 'VILL',
        'Bogotá': 'BOG',
        'Bogota': 'BOG',
        'Barranquilla': 'BARR'
      };
      const prefix = prefixMap[formData.sede] || formData.sede.toUpperCase().replace(/[^A-Z]/g, '').substring(0, 4);
      const year = new Date().getFullYear();

      const { data: lastContratos, error: countError } = await supabase
        .from('contratos')
        .select('numero_contrato')
        .like('numero_contrato', `${prefix}-${year}-%`)
        .order('numero_contrato', { ascending: false })
        .limit(1);

      if (countError) throw countError;

      let correlativo = 1;
      if (lastContratos && lastContratos.length > 0) {
        const parts = lastContratos[0].numero_contrato.split('-');
        if (parts.length === 3) correlativo = parseInt(parts[2], 10) + 1;
      }
      const numero_contrato = `${prefix}-${year}-${String(correlativo).padStart(4, '0')}`;

      const validArreglos = arreglos.filter(a => a.tipo.trim() !== '');

      // ----------------------------------------------------
      // RECALCULO ESTRICTO DE FINANZAS
      // ----------------------------------------------------
      const valorAlquilerBase = parseFloat(String(formData.valor_total).replace(/[^0-9.-]+/g, "")) || 0;
      const serviciosAdicionales = parseFloat(String(formData.servicios_adicionales).replace(/[^0-9.-]+/g, "")) || 0;
      const abonoInicial = parseFloat(String(formData.anticipo).replace(/[^0-9.-]+/g, "")) || 0;
      
      const valorAlquilerConDescuento = Math.max(0, valorAlquilerBase - descuentoAliado - descuentoPromo);
      const verdaderoValorTotal = valorAlquilerConDescuento + serviciosAdicionales;

      assertFirstVisitReady();
      const payload = {
        ...(firstVisit?{primera_cita_id:firstVisit.id}:{}),
        numero_contrato,
        numero_factura: numeroFactura,
        ...(siigoFactura.activa && !isEditMode ? { siigo_tipo_factura: siigoFactura.tipo_factura, siigo_tipo_venta: siigoFactura.tipo_venta } : {}),
        estado: 'borrador',
        ...(formData.fecha_elaboracion ? { fecha_elaboracion: formData.fecha_elaboracion } : {}),

        // Cliente
        cliente_nombre: formData.cliente_nombre.trim(),
        cliente_documento: formData.cliente_documento.trim(),
        cliente_whatsapp: formData.whatsapp.trim(),
        cliente_email: formData.cliente_email.trim(),
        cliente_direccion: formData.direccion.trim(),
        ciudad: formData.ciudad.trim() || null,
        quinceanera_name: formData.quinceanera_name.trim(),

        // Logística
        sede: formData.sede,
        sede_id: formData.sede_id,
        tipo_evento: formData.tipo_evento,
        tipo_entrega: formData.tipo_entrega,
        asesora: formData.asesora.trim(),
        asesora_id: formData.asesora_id,

        // Fechas
        fecha_evento: formData.tipo_evento === 'PreXV' ? formData.fecha_fotografia : formData.fecha_evento,
        ...prexvPayload(),
        fecha_cita_medidas: formData.cita_medidas || null,
        fecha_prueba_final: formData.prueba_final || null,
        hora_cita_medidas: formData.hora_cita_medidas || null,
        hora_prueba_final: formData.hora_prueba_final || null,
        fecha_entrega_envio: formData.fecha_entrega || null,

        // Finanzas Recalculadas
        valor_total: verdaderoValorTotal,
        anticipo: abonoInicial,
        total_arreglos: totalArreglos,
        valor_deposito: depositoInicial,
        ...allyModePayload(aliadoModo, descuentoAliado),
        ...promoPayload(),

        // Garantías/Depósitos
      banco_deposito: formData.deposito_banco || null,
        medio_deposito: formData.deposito_medio || null,
        tipo_cuenta_deposito: formData.deposito_tipo_cuenta || null,
        numero_cuenta_deposito: formData.deposito_numero || null,
        titular_cuenta_deposito: formData.deposito_titular || null,
        tipo_documento_cliente: formData.tipo_documento_cliente || null,
        tipo_documento_titular: formData.tipo_documento_titular || null,
        documento_titular: formData.documento_titular || null,

        // Extras Mantenidos
        accesorios: accesoriosSeleccionados,
        metodos_pago: metodosPago,

        // Vestido Principal (para consistencia con Dashboard)
        vestido_id: resolved.length > 0 ? resolved[0].id : null,

        bloqueo_especial_referencia: resolvedSpecialBlock?.referencia || null,
        bloqueo_especial_fecha: resolvedSpecialBlock?.fecha || null,
        bloqueo_especial_vestido_id: resolvedSpecialBlock?.id || null,
        fechas_bloqueo_especial: Array.from(new Set(fechasBloqueoEspecial.filter(Boolean))).sort(),

        // Estado de Aprobación (Zona Amarilla)
        estado_aprobacion: 'pendiente_admin'
      };

      const { data: newDoc, error: errC } = await supabase
        .from('contratos')
        .insert([sinFechasVacias(payload)])
        .select('id')
        .single();

      if (errC) throw errC;
      if (newDoc?.id) await sendAllyMeasures(newDoc.id);
      if (newDoc?.id) await syncRetablo(newDoc.id);


      // 3. Vincular vestidos
      const itemPayload = resolved.map(rv => ({
        contrato_id: newDoc.id,
        vestido_id: rv.id,
        tipo_uso: rv.tipo,
        observaciones: rv.observaciones,
        valor: resolved.length > 1 ? valorDe(vestidos[rv.idx]) || null : null
      }));

      const { error: errV } = await supabase.from('contrato_items_vestidos').insert(itemPayload);
      if (errV) throw errV;
      await guardarConceptosContrato(newDoc.id, conceptosLineas);

      // 4. Inserción de Tabla Relacional de Arreglos
      if (validArreglos.length > 0 && newDoc) {
        const arreglosPayload = validArreglos.map(a => ({
          contrato_id: newDoc.id,
          tipo: a.tipo.trim(),
          cm: a.cm.trim() ? a.cm.trim() : null,
          precio: parseFloat(a.precio) || 0
        }));
        const { error: arreglosError } = await supabase.from('arreglos').insert(arreglosPayload);
        if (arreglosError) {
          console.error("Error al insertar los arreglos en la solicitud de excepción", arreglosError);
        }
      }

      // Bitácora para servicios adicionales
      if (serviciosAdicionales > 0 && newDoc) {
        await supabase.from('bitacora_contratos').insert([{
          contrato_id: newDoc.id,
          usuario_email: 'Sistema',
          accion: 'Registro de Servicios Adicionales',
          detalle: `Se agregaron servicios adicionales por un valor de $${serviciosAdicionales}`
        }]);
      }

      // 5. Registrar en Bitácora
      const { data: { user } } = await supabase.auth.getUser();
      const detalleMilestones = [
        formData.fecha_evento && `Evento: ${formData.fecha_evento}`,
        formData.fecha_fotografia && `Sesión Pre-XV: ${formData.fecha_fotografia}`,
        resolvedSpecialBlock && `Bloqueo especial: ${resolvedSpecialBlock.referencia} · ${resolvedSpecialBlock.fecha}`,
        fechasBloqueoEspecial.filter(Boolean).length > 0 && `Fechas especiales: ${Array.from(new Set(fechasBloqueoEspecial.filter(Boolean))).sort().join(', ')} · Todas las referencias del contrato`
      ].filter(Boolean).join(' | ');

      await supabase.from('bitacora_contratos').insert([{
        contrato_id: newDoc.id,
        usuario_email: user?.email,
        accion: 'Solicitud de excepción por alistamiento',
        detalle: `Vestido ${alistamientoData?.referencia} (Alerta en #${alistamientoData?.contratoPadre}). Logística: ${detalleMilestones}`
      }]);

      toast.success(`✅ Solicitud enviada. El contrato #${numero_contrato} quedó pendiente de aprobación.`);
      setShowYellowModal(false);
      router.push('/dashboard');
    } catch (err: any) {
      console.error('Error al procesar solicitud de excepción:', err.message, err);
      toast.error('Error al procesar solicitud: ' + err.message);
    } finally {
      setIsSubmittingException(false);
    }
  };

  const saveExistingContract = async (resolvedVestidos: any[], numeroFactura: string) => {
    if (!editingContractId) throw new Error('No hay un contrato seleccionado para editar.');

    const valorAlquilerBase = parseFloat(String(formData.valor_total).replace(/[^0-9.-]+/g, "")) || 0;
    const serviciosAdicionales = parseFloat(String(formData.servicios_adicionales).replace(/[^0-9.-]+/g, "")) || 0;
    const verdaderoValorTotal = Math.max(0, valorAlquilerBase - descuentoAliado - descuentoPromo) + serviciosAdicionales;
    // Already invoiced in Siigo: a change of value or customer is corrected there by itself (private.siigo_ajuste_contrato); warn first.
    {
      const antes = Number(editingSnapshot?.valor_total || 0), dif = Math.round(verdaderoValorTotal - antes);
      const otraCedula = String(editingSnapshot?.cliente_documento || '').replace(/\D/g, '') !== formData.cliente_documento.replace(/\D/g, '') && String(editingSnapshot?.cliente_documento || '').replace(/\D/g, '').length >= 5;
      if (Math.abs(dif) > 1000 || otraCedula) {
        const { data: sg } = await supabase.rpc('siigo_contrato', { p_contrato: editingContractId });
        const facturado = ((sg as { documentos?: { tipo: string; estado: string }[] } | null)?.documentos || []).some(d => d.tipo === 'factura' && d.estado === 'enviado');
        const que = otraCedula ? 'una nota crédito total y una factura nueva con la nueva clienta' : `la corrección de la misma factura de $${antes.toLocaleString('es-CO')} a $${Math.round(verdaderoValorTotal).toLocaleString('es-CO')} (sin factura adicional)`;
        if (facturado && !window.confirm(`Este contrato ya está facturado en Siigo. Al guardar se enviará ${que}. ¿Continuar?`)) throw new Error('Cambios no guardados.');
      }
    }
    const abonoInicial = parseFloat(String(formData.anticipo).replace(/[^0-9.-]+/g, "")) || 0;

    const datos = {
      numero_factura: numeroFactura,
      cliente_nombre: formData.cliente_nombre.trim(),
      cliente_documento: formData.cliente_documento.trim(),
      cliente_whatsapp: formData.whatsapp.trim(),
      cliente_email: formData.cliente_email.trim(),
      cliente_direccion: formData.direccion.trim(),
        ciudad: formData.ciudad.trim() || null,
      quinceanera_name: formData.quinceanera_name.trim(),
      sede: formData.sede,
      sede_id: formData.sede_id,
      asesora: formData.asesora.trim(),
      asesora_id: formData.asesora_id,
      tipo_evento: formData.tipo_evento,
      tipo_entrega: formData.tipo_entrega,
      fecha_evento: formData.tipo_evento === 'PreXV' ? formData.fecha_fotografia : (formData.fecha_evento || null),
      fecha_pre_xv: formData.fecha_fotografia || null,
      fecha_cita_medidas: formData.cita_medidas || null,
      fecha_prueba_final: formData.prueba_final || null,
      hora_cita_medidas: formData.hora_cita_medidas || null,
      hora_prueba_final: formData.hora_prueba_final || null,
      fecha_entrega_envio: formData.fecha_entrega || null,
      fecha_fotografia: prexv.fecha_fotografia || null,
      fecha_maquillaje: prexv.fecha_maquillaje || null,
      valor_total: verdaderoValorTotal,
      // No «anticipo» when editing (owner's order 23/12/2026): a form opened before new abonos overwrote the paid total.
      // The paid total only changes with the abonos themselves or with «corregir_valores_iniciales_contrato» below.
      total_arreglos: totalArreglos,
      ...allyModePayload(aliadoModo, descuentoAliado),
      banco_deposito: formData.deposito_banco || null,
        medio_deposito: formData.deposito_medio || null,
      tipo_cuenta_deposito: formData.deposito_tipo_cuenta || null,
      numero_cuenta_deposito: formData.deposito_numero || null,
      titular_cuenta_deposito: formData.deposito_titular || null,
        tipo_documento_cliente: formData.tipo_documento_cliente || null,
        tipo_documento_titular: formData.tipo_documento_titular || null,
        documento_titular: formData.documento_titular || null,
      accesorios: accesoriosSeleccionados,
      metodos_pago: metodosPago,
      prexv_componentes: prexv.prexv_componentes || [],
      prexv_fotografo: prexv.prexv_fotografo || null,
      prexv_maquilladora: prexv.prexv_maquilladora || null,
      prexv_locacion: prexv.prexv_locacion || null,
      prexv_fotografo_agendado: Boolean(prexv.prexv_fotografo_agendado),
      prexv_maquilladora_agendada: Boolean(prexv.prexv_maquilladora_agendada),
      prexv_locacion_confirmada: Boolean(prexv.prexv_locacion_confirmada),
      autoriza_uso_imagen: formData.autoriza_uso_imagen,
      fechas_bloqueo_especial: Array.from(new Set(fechasBloqueoEspecial.filter(Boolean))).sort()
    };

    const vestidosPayload = resolvedVestidos.map(v => ({
      vestido_id: v.id,
      tipo_uso: v.tipo,
      tipo: v.tipo,
      observaciones: v.observaciones?.trim() || null,
      valor: resolvedVestidos.length > 1 ? valorDe(vestidos[v.idx]) || null : null
    }));

    const arreglosPayload = arreglos
      .filter(a => a.tipo.trim() !== '')
      .map(a => ({
        tipo: a.tipo.trim(),
        cm: a.cm.trim() || null,
        precio: parseFloat(a.precio) || 0
      }));

    if (canFixInitial) {
      const anticipoAnterior = Number(editingSnapshot?.anticipo || 0);
      const depositoNuevo = parseFloat(String(formData.valor_deposito).replace(/[^0-9.-]+/g, "")) || 0;
      const depositoAnterior = Number(editingSnapshot?.valor_deposito || 0);
      if (abonoInicial !== anticipoAnterior || depositoNuevo !== depositoAnterior) {
        if (motivoValores.trim().length < 10) throw new Error('Escribe el motivo de la corrección del abono inicial o del depósito (mínimo 10 caracteres).');
        const { error: fixError } = await supabase.rpc('corregir_valores_iniciales_contrato', {
          p_contrato: editingContractId,
          p_anticipo: abonoInicial !== anticipoAnterior ? abonoInicial : null,
          p_deposito: depositoNuevo !== depositoAnterior ? depositoNuevo : null,
          p_motivo: motivoValores.trim()
        });
        if (fixError) throw fixError;
      }
    }

    const { data, error } = await supabase.rpc('editar_contrato_completo_admin', {
      p_contrato: editingContractId,
      p_datos: sinFechasVacias(datos),
      p_vestidos: vestidosPayload,
      p_arreglos: arreglosPayload
    });

    if (error) throw error;
    await guardarConceptosContrato(editingContractId, conceptosLineas);
    await supabase.from('contratos').update({ tipo_documento_cliente: formData.tipo_documento_cliente || null, tipo_documento_titular: formData.tipo_documento_titular || null, documento_titular: formData.documento_titular || null, ciudad: formData.ciudad.trim() || null }).eq('id', editingContractId);
    await syncRetablo(editingContractId);

    toast.success(`✅ Contrato ${editingContractNumber || data?.numero_contrato || ''} actualizado correctamente`);
    router.push(`/dashboard?contratoId=${encodeURIComponent(editingContractId)}`);
  };

  const handleSubmit = async (e?: React.FormEvent, confirmado = false) => {
    if (e) e.preventDefault();
    if (!isEditMode && !formData.fecha_elaboracion) { toast.error('Elige la fecha de elaboración en el calendario.'); document.querySelector<HTMLInputElement>('[name="fecha_elaboracion"]')?.focus(); return; }
    if (prexv.prexv_componentes?.length && !formData.fecha_fotografia) { toast.error('Indica la fecha de sesión PRE-XV.'); return; }
    const conceptoError = errorConceptos(conceptosLineas);
    if (conceptoError) { toast.error(conceptoError); return; }
    if ((formData.tipo_evento === 'Evento' || formData.tipo_evento === 'Ambos') && !formData.fecha_evento) { toast.error('Falta la fecha del evento.'); document.querySelector<HTMLInputElement>('[name="fecha_evento"]')?.focus(); return; }
    if (formData.tipo_evento === 'PreXV' && !formData.fecha_fotografia) { toast.error('Falta la fecha de la sesión PRE-XV.'); return; }
    // Error prevention (owner's order, 01/12/2026): impossible event dates (past, more than 2 years ahead or a mistyped year like 0026).
    if (!isEditMode && formData.fecha_evento) {
      const hoyStr = new Date(Date.now() - 5 * 3600000).toISOString().slice(0, 10), maxStr = `${Number(hoyStr.slice(0, 4)) + 2}${hoyStr.slice(4)}`;
      if (formData.fecha_evento < hoyStr || formData.fecha_evento > maxStr) { toast.error('Revisa la fecha del evento: no puede ser pasada ni a más de 2 años (revisa el año).'); document.querySelector<HTMLInputElement>('[name="fecha_evento"]')?.focus(); return; }
    }
    // Duplicate: the same client already has a valid contract for the same event date.
    if (!isEditMode && !confirmado && formData.fecha_evento && formData.cliente_documento.trim()) {
      const { data: dup } = await supabase.from('contratos').select('numero_contrato').eq('cliente_documento', formData.cliente_documento.trim()).eq('fecha_evento', formData.fecha_evento)
        .not('estado', 'in', '("anulado","cancelado","cancelada","rechazado")').limit(1);
      if (dup?.length && !window.confirm(`Esta clienta ya tiene el contrato ${dup[0].numero_contrato} para la misma fecha de evento. ¿Es un contrato nuevo y distinto? (Si es el mismo, cancela y edita ese contrato.)`)) return;
    }
    if (!formData.por_agendar && (!formData.cita_medidas || !formData.prueba_final || !formData.fecha_entrega)) { toast.error('Indica las fechas de cita de medidas, prueba final y entrega/envío, o marca «Fechas por agendar».'); document.querySelector<HTMLInputElement>('[name="cita_medidas"]')?.focus(); return; }

    let depositoInicial: number;
    try { depositoInicial = initialDepositAmount(formData.valor_deposito); }
    catch { toast.error('El depósito debe ser un valor válido mayor o igual a cero.'); return; }
    let numeroFactura: string;
    try {
      numeroFactura = requireInvoice(formData.numero_factura);
    } catch {
      toast.error(INVOICE_REQUIRED_MESSAGE);
      document.getElementById('numero_factura')?.focus();
      return;
    }

    const errorRetablo = retabloError(retablo);
    if (errorRetablo) { toast.error(errorRetablo); return; }
    const errorValoresV = valoresVestidosError();
    if (errorValoresV) { toast.error(errorValoresV); return; }
    const errorModo = aliadoModoError();
    if (errorModo) { toast.error(errorModo); return; }

    // 0. Validación de Vestido Obligatorio
    // Services without a dress (laundry, petticoat rental…): a contract may carry only additional concepts (owner's order, 09/12/2026).
    const hasValidDress = vestidos.some(v => v.vestido_id || v.referencia.trim().length > 0);
    if (!hasValidDress && !conceptosLineas.length) {
      toast.error('¡Atención! Asigna al menos un vestido o, si es solo lavandería, agrégala en «Qué incluye además del vestido». El cancán de alquiler va aquí, por su código.');
      return;
    }

    // Soporte obligatorio del anticipo (también se valida en la base de datos)
    const abonoConSoporte = parseFloat(String(formData.anticipo).replace(/[^0-9.-]+/g, "")) || 0;
    // Autorización de datos (una vez por persona): obligatoria la de tratamiento en contratos nuevos.
    if (!isEditMode && dataAuthState?.estado !== 'autorizada' && !dataAuth.tratamiento) { toast.error('Marca la autorización de tratamiento de datos de la clienta (obligatoria).'); return; }
    if (!isEditMode && commercialPending(dataAuth, dataAuthState)) { toast.error(COMMERCIAL_REQUIRED); return; }
    // «Efectivo» = the deposit is returned in cash at the store: no bank account is needed.
    if (!isEditMode && cuentaObligatoria && formData.deposito_banco !== DEVOLUCION_EFECTIVO && Number(formData.valor_deposito || 0) > 0 && (!formData.deposito_banco || !formData.deposito_tipo_cuenta || !formData.deposito_numero.trim() || !formData.deposito_titular.trim())) { toast.error('Completa la cuenta o llave para devolver el depósito: banco, tipo, número y titular.'); return; }
    const llaveInvalida = formData.deposito_numero.trim() ? keyError(formData.deposito_tipo_cuenta, formData.deposito_numero) : null;
    if (llaveInvalida) { toast.error(llaveInvalida); return; }
    if (!isEditMode && abonoConSoporte > 0) {
      if (subiendoSoporte) { toast.error('Espera a que termine de subir el soporte del anticipo.'); return; }
      if (!anticipoSoportes.length && !soporteDespues) { toast.error('Falta el soporte de ingreso. Adjunta el comprobante del anticipo o marca «El soporte lo adjunto después».'); return; }
      // Without a method the payment was saved as «Múltiple/Otro»: no cash register account and no Siigo payment form.
      if (!metodosPago.length) { toast.error('Elige el medio de pago del abono (efectivo, transferencia, tarjeta…).'); return; }
      if (metodosPago.length > 1) {
        const partes = metodosPago.map(mp => Number(montosMedios[mp] || 0));
        if (partes.some(v => v <= 0)) { toast.error('Escribe cuánto pagó la clienta con cada medio de pago del abono.'); return; }
        if (partes.reduce((a, b) => a + b, 0) !== abonoConSoporte) { toast.error(`Los valores por medio de pago deben sumar el abono: ${cop(abonoConSoporte)}.`); return; }
        if (!anticipoSoportes.length) { toast.error('Con más de un medio de pago adjunta el soporte del abono ahora.'); return; }
      }
    }
    // The initial payment goes to today's cash register: if it is already closed, the money would stay out of it (owner's order, 03/12/2026).
    if (!isEditMode && abonoConSoporte > 0 && formData.sede_id) {
      const { data: cerrada } = await supabase.rpc('caja_dia_esta_cerrado', { p_sede: formData.sede_id, p_fecha: null });
      if (cerrada === true) { toast.error('La caja de hoy de esta sede ya está cerrada: pide en Cierres de caja que la reabran para registrar el abono, así el dinero queda en la caja.'); return; }
      // A cash initial payment takes the contract date: if that day's cash register is closed, it must be reopened first (owner's order, 11/12/2026).
      const fechaContrato = formData.fecha_elaboracion;
      const hoy = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
      const limite = new Date(Date.now() - 31 * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/Bogota' });
      if (fechaContrato && fechaContrato < hoy && fechaContrato >= limite && metodosPago.some(m => /efectivo/i.test(m))) {
        const { data: cerradaContrato } = await supabase.rpc('caja_dia_esta_cerrado', { p_sede: formData.sede_id, p_fecha: fechaContrato });
        if (cerradaContrato === true) { toast.error(`La caja del ${fechaContrato.split('-').reverse().join('/')} ya está cerrada: pide en Cierres de caja que la reabran para registrar este abono en efectivo en ese día. Luego vuelve a guardar el contrato.`); return; }
      }
    }

    // Final check (owner's order): the advisor reviews a summary and confirms before anything is saved.
    if (!confirmado) { setVerificar(true); return; }
    setVerificar(false);

    setLoading(true);

    // 0. Resetear Advertencias previas
    setCrossBranchWarning({ active: false, origin: '', codigo: '' });

    // 1. Resolución de códigos a IDs de vestidos
    let resolvedVestidos: any[] = [];
    try {
      resolvedVestidos = await resolveVestidoIds(vestidos);
    } catch (err: any) {
      toast.error(err.message);
      setLoading(false);
      return;
    }

    let resolvedSpecialBlock: any = null;
    try {
      if (!isEditMode) {
        resolvedSpecialBlock = await resolveBloqueoEspecial();

      }

    } catch (err: any) {
      toast.error(err.message);
      setLoading(false);
      return;
    }

    // 2. PRIORIDAD 1: Validar Inventario (Calendario Global)
    const isAvailable = await checkInventory(resolvedVestidos, editingContractId, resolvedSpecialBlock);
    if (!isAvailable) {
      setLoading(false);
      return;
    }

    // 3. PRIORIDAD 2: Validar Sede (Cruce de Sedes)
    const conflictSede = resolvedVestidos.find(rv => rv.sede_actual_id !== formData.sede_id);
    if (conflictSede) {
      setCrossBranchWarning({ active: true, origin: conflictSede.sede_nombre, codigo: conflictSede.referencia });
      if (!adminAuthorizedTransfer && userRole !== 'admin') {
        toast.error(`⚠️ El vestido ${conflictSede.referencia} pertenece a la sede ${conflictSede.sede_nombre}. Autoriza el traslado.`);
        setLoading(false);
        return;
      }
    }

    if (isEditMode && editingContractId) {
      try {
        await saveExistingContract(resolvedVestidos, numeroFactura);
      } catch (error: any) {
        console.error('Error actualizando contrato existente:', error);
        toast.error(error?.message || 'No se pudo actualizar el contrato.');
      } finally {
        setLoading(false);
      }
      return;
    }

    try {
      // 2. Determinar el prefijo
      const prefixMap: Record<string, string> = {
        'Villavicencio': 'VILL',
        'Bogotá': 'BOG',
        'Bogota': 'BOG',
        'Barranquilla': 'BARR'
      };
      const prefix = prefixMap[formData.sede] || formData.sede.toUpperCase().replace(/[^A-Z]/g, '').substring(0, 4);
      const year = new Date().getFullYear();

      // 3. Obtener correlativo
      const { data: lastContratos, error: countError } = await supabase
        .from('contratos')
        .select('numero_contrato')
        .like('numero_contrato', `${prefix}-${year}-%`)
        .order('numero_contrato', { ascending: false })
        .limit(1);

      if (countError) throw countError;

      let correlativo = 1;
      if (lastContratos && lastContratos.length > 0) {
        const parts = lastContratos[0].numero_contrato.split('-');
        if (parts.length === 3) correlativo = parseInt(parts[2], 10) + 1;
      }
      const numero_contrato = `${prefix}-${year}-${String(correlativo).padStart(4, '0')}`;

      const validArreglos = arreglos.filter(a => a.tipo.trim() !== '');

      // ----------------------------------------------------
      // RECALCULO ESTRICTO DE FINANZAS
      // ----------------------------------------------------
      const valorAlquilerBase = parseFloat(String(formData.valor_total).replace(/[^0-9.-]+/g, "")) || 0;
      const serviciosAdicionales = parseFloat(String(formData.servicios_adicionales).replace(/[^0-9.-]+/g, "")) || 0;
      const abonoInicial = parseFloat(String(formData.anticipo).replace(/[^0-9.-]+/g, "")) || 0;
      
      const valorAlquilerConDescuento = Math.max(0, valorAlquilerBase - descuentoAliado - descuentoPromo);
      const verdaderoValorTotal = valorAlquilerConDescuento + serviciosAdicionales;

      // 5. Inserción ERP: Mapeo Estricto de Columnas
      assertFirstVisitReady();
      const payload = {
        ...(firstVisit?{primera_cita_id:firstVisit.id}:{}),
        numero_contrato,
        numero_factura: numeroFactura,
        ...(siigoFactura.activa && !isEditMode ? { siigo_tipo_factura: siigoFactura.tipo_factura, siigo_tipo_venta: siigoFactura.tipo_venta } : {}),
        estado: 'borrador',
        ...(formData.fecha_elaboracion ? { fecha_elaboracion: formData.fecha_elaboracion } : {}),

        // Cliente
        cliente_nombre: formData.cliente_nombre.trim(),
        cliente_documento: formData.cliente_documento.trim(),
        cliente_whatsapp: formData.whatsapp.trim(),
        cliente_email: formData.cliente_email.trim(),
        cliente_direccion: formData.direccion.trim(),
        ciudad: formData.ciudad.trim() || null,
        quinceanera_name: formData.quinceanera_name.trim(),

        // Logística
        sede: formData.sede,
        sede_id: formData.sede_id,
        tipo_evento: formData.tipo_evento,
        tipo_entrega: formData.tipo_entrega,
        asesora: formData.asesora.trim(),
        asesora_id: formData.asesora_id,

        // Fechas
        fecha_evento: formData.tipo_evento === 'PreXV' ? formData.fecha_fotografia : formData.fecha_evento,
        ...prexvPayload(),
        fecha_cita_medidas: formData.cita_medidas || null,
        fecha_prueba_final: formData.prueba_final || null,
        hora_cita_medidas: formData.hora_cita_medidas || null,
        hora_prueba_final: formData.hora_prueba_final || null,
        fecha_entrega_envio: formData.fecha_entrega || null,

        // Finanzas Recalculadas
        valor_total: verdaderoValorTotal,
        anticipo: abonoInicial,
        total_arreglos: totalArreglos,
        valor_deposito: depositoInicial,
        ...allyModePayload(aliadoModo, descuentoAliado),
        ...promoPayload(),

        // Garantías/Depósitos
        banco_deposito: formData.deposito_banco || null,
        medio_deposito: formData.deposito_medio || null,
        tipo_cuenta_deposito: formData.deposito_tipo_cuenta || null,
        numero_cuenta_deposito: formData.deposito_numero || null,
        titular_cuenta_deposito: formData.deposito_titular || null,
        tipo_documento_cliente: formData.tipo_documento_cliente || null,
        tipo_documento_titular: formData.tipo_documento_titular || null,
        documento_titular: formData.documento_titular || null,

        // Extras Mantenidos
        accesorios: accesoriosSeleccionados,
        metodos_pago: metodosPago,

        // Vestido Principal (para consistencia con Dashboard)
        vestido_id: resolvedVestidos.length > 0 ? resolvedVestidos[0].id : null,

        bloqueo_especial_referencia: resolvedSpecialBlock?.referencia || null,
        bloqueo_especial_fecha: resolvedSpecialBlock?.fecha || null,
        bloqueo_especial_vestido_id: resolvedSpecialBlock?.id || null,
        fechas_bloqueo_especial: Array.from(new Set(fechasBloqueoEspecial.filter(Boolean))).sort(),

        // Estado de Aprobación (Zona Amarilla)
        estado_aprobacion: 'aprobado',
        autoriza_uso_imagen: formData.autoriza_uso_imagen
      };

      const { data: insertedContract, error: insertError } = await supabase.from('contratos').insert([sinFechasVacias(payload)]).select('id').single();

      if (insertError) throw insertError;
      try { await saveDataAuthorization({ documento: formData.cliente_documento.trim(), telefono: formData.whatsapp, nombre: formData.cliente_nombre.trim(), email: formData.cliente_email.trim(), sede: formData.sede_id || null, origen: 'contrato', choice: dataAuth, state: dataAuthState }); }
      catch (e) { toast.error('Contrato guardado, pero no se registró la autorización de datos: ' + (e instanceof Error ? e.message : '')); }
      if (insertedContract?.id) await syncRetablo(insertedContract.id);
      if (insertedContract?.id) await sendAllyMeasures(insertedContract.id);

      // REGISTRO DE RECAUDO REAL: Si hay abono inicial, insertarlo inmediatamente en la tabla 'pagos'
      if (abonoInicial > 0 && insertedContract) {
        const metodosString = metodosPago && metodosPago.length > 0 ? metodosPago.join(', ') : 'Múltiple/Otro';
        const dividido = metodosPago.length > 1 && anticipoSoportes.length > 0;
        const { error: pagoError } = dividido ? { error: null } : !anticipoSoportes.length && soporteDespues
          ? await supabase.rpc('registrar_abono_inicial_sin_soporte', { p_contrato: insertedContract.id, p_valor: abonoInicial, p_medio: metodosString, p_fecha: formData.fecha_elaboracion || null })
          : await supabase.rpc('registrar_pago_con_soporte', {
          p_contrato: insertedContract.id,
          p_valor: abonoInicial,
          p_medio: metodosString,
          p_recibo: '',
          p_observaciones: 'Abono inicial al firmar contrato',
          p_soportes: anticipoSoportes,
          p_fecha: formData.fecha_elaboracion || null,
        });
        if (dividido) {
          // One payment per method: the cash register and Siigo get each part with its own method. Each payment needs its own copy of the support.
          let fallo = '';
          for (const [i, mp] of metodosPago.entries()) {
            const valor = Number(montosMedios[mp] || 0);
            let soportes = anticipoSoportes;
            if (i > 0) {
              soportes = [];
              for (const s of anticipoSoportes) {
                const copia = s.path.replace(/(\.[a-z0-9]+)?$/i, `-medio${i}$1`);
                const { error: ce } = await supabase.storage.from(SUPPORT_BUCKET).copy(s.path, copia);
                if (ce) { fallo = ce.message; break; }
                soportes.push({ ...s, path: copia });
              }
              if (fallo) break;
            }
            const { error: pe } = await supabase.rpc('registrar_pago_con_soporte', { p_contrato: insertedContract.id, p_valor: valor, p_medio: mp, p_recibo: '', p_observaciones: 'Abono inicial al firmar contrato', p_soportes: soportes, p_fecha: formData.fecha_elaboracion || null });
            if (pe) { fallo = pe.message; break; }
          }
          if (fallo) toast.error(`El contrato se creó, pero el abono no quedó completo: ${fallo} Revisa los abonos del contrato y avisa a administración.`);
        } else {
        if (!pagoError && !anticipoSoportes.length && soporteDespues) toast.warning('Abono guardado sin soporte: adjúntalo desde el contrato o Cierres de caja antes de cerrar la caja de hoy.');
        if (pagoError) {
          console.error("Error al registrar el anticipo en pagos:", pagoError);
          toast.error(`El contrato se creó, pero el anticipo no quedó registrado: ${pagoError.message} Avisa a administración para registrarlo sin duplicar el valor.`);
        }
        }
      }


      // 6. Inserción del Array Múltiple de Vestidos (usando vestido_id numérico)
      if (resolvedVestidos.length > 0 && insertedContract) {
        const vestidosPayload = resolvedVestidos.map(v => ({
          contrato_id: insertedContract.id,
          vestido_id: v.id,
          tipo_uso: v.tipo,
          observaciones: v.observaciones.trim(),
          valor: resolvedVestidos.length > 1 ? valorDe(vestidos[v.idx]) || null : null
        }));
        const { error: vestidosError } = await supabase.from('contrato_items_vestidos').insert(vestidosPayload);
        if (vestidosError) {
          console.error("Error al insertar items de vestido", vestidosError);
          throw vestidosError;
        }
      }
      if (insertedContract) await guardarConceptosContrato(insertedContract.id, conceptosLineas);

      // 7. Inserción de Tabla Relacional de Arreglos
      if (validArreglos.length > 0 && insertedContract) {
        const arreglosPayload = validArreglos.map(a => ({
          contrato_id: insertedContract.id,
          tipo: a.tipo.trim(),
          cm: a.cm.trim() ? a.cm.trim() : null,
          precio: parseFloat(a.precio) || 0
        }));
        const { error: arreglosError } = await supabase.from('arreglos').insert(arreglosPayload);
        if (arreglosError) {
          console.error("Error al insertar los arreglos", arreglosError);
        }
      }

      // Bitácora para servicios adicionales
      if (serviciosAdicionales > 0 && insertedContract) {
        await supabase.from('bitacora_contratos').insert([{
          contrato_id: insertedContract.id,
          usuario_email: 'Sistema',
          accion: 'Registro de Servicios Adicionales',
          detalle: `Se agregaron servicios adicionales por un valor de $${serviciosAdicionales}`
        }]);
      }

      // 8. Registro de Excepción en Bitácora (NUEVA TABLA: bitacora_contratos) - Solo para casos legacy si llegaran aquí
      if (false && insertedContract) {
        const targetId = (insertedContract as any).id;
        const { data: { user } } = await supabase.auth.getUser();

        await supabase.from('bitacora_contratos').insert([{
          contrato_id: targetId,
          usuario_email: user?.email || 'Sistema',
          accion: 'Solicitud de excepción por alistamiento',
          detalle: `Se solicita alquilar vestido ${vestidos[0]?.referencia || 'N/A'} en periodo de preparación (Alistamiento)`
        }]);

        toast.success(`✅ Solicitud enviada. El contrato #${numero_contrato} quedó pendiente de aprobación.`);
      } else {
        const { data: { user: authUser } } = await supabase.auth.getUser();
        const detail = [
          formData.fecha_evento && `Evento: ${formData.fecha_evento}`,
          formData.fecha_fotografia && `Sesión Pre-XV: ${formData.fecha_fotografia}`,
          resolvedSpecialBlock && `Bloqueo especial: ${resolvedSpecialBlock.referencia} · ${resolvedSpecialBlock.fecha}`,
        fechasBloqueoEspecial.filter(Boolean).length > 0 && `Fechas especiales: ${Array.from(new Set(fechasBloqueoEspecial.filter(Boolean))).sort().join(', ')} · Todas las referencias del contrato`
        ].filter(Boolean).join(' | ');

        await supabase.from('bitacora_contratos').insert([{
          contrato_id: insertedContract.id,
          usuario_email: authUser?.email || 'Sistema',
          accion: 'Creación de contrato (Solo Vestidos)',
          detalle: `Contrato administrativo generado. Logística: ${detail}`
        }]);

        toast.success(`✅ Contrato ${numero_contrato} registrado exitosamente ERP`);
      }


      router.push('/dashboard');

    } catch (error: any) {
      console.error('Error al guardar contrato ERP:', error);
      toast.error(error?.message || 'Ocurrió un error al procesar la inserción en el sistema.');
    } finally {
      setLoading(false);
    }
  };

  // Auxiliares visuales
  const numericDoc = (name: string) => (name === 'cliente_documento' && NUMERIC_DOCS.includes(formData.tipo_documento_cliente)) || (name === 'documento_titular' && NUMERIC_DOCS.includes(formData.tipo_documento_titular));
  const renderTextInput = (label: string, name: keyof typeof formData, icon: React.ReactNode, type = "text", req = false, extraClasses = "") => (
    <div className={`space-y-1 ${extraClasses}`}>
      <label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
        {icon} {label} {req && <span className="text-rose-500">*</span>}
      </label>
      <input
        type={MONEY_FIELDS.includes(name) ? 'text' : type}
        inputMode={MONEY_FIELDS.includes(name) || numericDoc(name) ? 'numeric' : undefined}
        name={name}
        value={MONEY_FIELDS.includes(name) ? moneyShow(formData[name]) : String(formData[name])}
        onChange={MONEY_FIELDS.includes(name) ? (e) => setFormData(prev => ({ ...prev, [name]: moneyValue(e.target.value) }))
          : numericDoc(name) ? (e) => setFormData(prev => ({ ...prev, [name]: onlyDigits(e.target.value) })) : handleChange}
        disabled={isEditMode && name === 'anticipo' && !canFixInitial}
        title={isEditMode && name === 'anticipo' && !canFixInitial ? 'Los abonos de un contrato pactado se gestionan desde Registrar Abono / Pago.' : undefined}
        className="w-full bg-gray-50 border border-gray-200 text-gray-900 rounded-xl px-4 py-3 focus:outline-none focus:ring-2 focus:ring-rose-300 font-medium disabled:opacity-60 disabled:cursor-not-allowed"
        required={req}
      />
    </div>
  );

  if (!mounted) return null;
  if (isEditMode && (loadingEditContract || !editingSnapshot)) {
    return (
      <div className="min-h-screen bg-gray-100 flex flex-col items-center justify-center gap-4">
        <Loader2 className="w-10 h-10 animate-spin text-rose-500" />
        <p className="font-bold text-gray-600">Cargando contrato para edición...</p>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-100 flex flex-col items-center gap-4 py-8 font-sans px-2 sm:px-4 pb-24">
      <Toaster position="top-right" richColors />
      {(firstVisit||firstVisitLoading||firstVisitError)&&<div className="w-full max-w-5xl rounded-xl border border-rose-200 bg-rose-50 px-4 py-2 text-sm" role={firstVisitError?'alert':'status'}>{firstVisitError|| (firstVisitLoading?'Cargando primera cita…':`Contrato originado en ${firstVisit.codigo||'primera visita'}: ${firstVisit.cliente_nombre}. Al guardarlo quedará vinculado a su seguimiento.`)} <a className="font-bold underline" href="/dashboard/primeras-citas">Volver al Calendario</a></div>}

      <div className="w-full max-w-5xl bg-white rounded-3xl shadow-xl overflow-hidden border border-gray-200">


        {/* MODAL DE FIRMA (Actual) */}
        {/* Header Hero */}
        <div className="bg-gradient-to-r from-gray-900 to-rose-900 px-8 py-10 text-center relative overflow-hidden flex flex-col md:flex-row items-center justify-center gap-6">
          <button
            type="button"
            onClick={handleBack}
            className="absolute left-8 top-1/2 -translate-y-1/2 p-3 bg-white/10 hover:bg-white/20 text-white rounded-2xl border border-white/20 transition-all active:scale-95 group"
            title="Volver al Dashboard"
          >
            <ChevronLeft className="w-6 h-6 group-hover:-translate-x-1 transition-transform" />
          </button>

          <div className="relative z-10">
            <h1 className="text-3xl font-black text-white tracking-wide uppercase">
              {isEditMode ? 'Editar Contrato ERP' : 'Nuevo Contrato ERP'}
            </h1>
            <p className="text-rose-200 mt-1 font-medium tracking-[0.18em] uppercase opacity-80">
              {isEditMode ? `${editingContractNumber} · Estado: ${editingContractState}` : 'Ambar Couture'}
            </p>
          </div>

          <div className="absolute top-0 right-0 w-64 h-64 bg-rose-500 rounded-full mix-blend-multiply filter blur-3xl opacity-20 -translate-y-10 translate-x-10 animate-pulse"></div>
        </div>

        <form onSubmit={handleSubmit} className="p-6 sm:p-10 space-y-10">

          {isEditMode && (
            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-4 flex items-start gap-3">
              <ShieldCheck className="w-5 h-5 text-amber-600 mt-0.5 shrink-0" />
              <div>
                <p className="font-black text-amber-900 uppercase text-sm">Edición posterior al contrato</p>
                <p className="text-sm text-amber-800 mt-1">
                  Estás modificando el contrato pactado <strong>{editingContractNumber}</strong>. Los cambios quedarán auditados y se volverá a validar la disponibilidad de todos los vestidos.
                </p>
              </div>
            </div>
          )}


          {!isEditMode&&!firstVisit&&!aliadoModo.tiene&&<ContractVisitPicker onPick={id=>{if(sedesList.length)void loadVisit(id);}}/>}
          <ContractAllyMode extra={!isEditMode && <a href="/dashboard/ventas" className="px-5 py-2 rounded-xl border border-emerald-300 bg-emerald-50 text-sm font-bold text-emerald-700">Venta</a>} value={aliadoModo} onChange={setAliadoModo} descuento={descuentoAliado} descuentoPct={aliadoPct.descuento} minimoPct={aliadoPct.minimo} numero={editingContractNumber}
            total={Math.max(0, valorAlquilerNum - descuentoAliado - descuentoPromo) + (parseFloat(String(formData.servicios_adicionales).replace(/[^0-9.-]+/g, '')) || 0)}
            disabled={isEditMode && !['borrador','pendiente_admin'].includes(String(editingContractState).toLowerCase()) && String(userRole).toLowerCase() !== 'admin'}
            onAlly={a => setFormData(prev => ({ ...prev, cliente_nombre: a.nombre, cliente_documento: a.cedula, cliente_email: a.correo || '', whatsapp: a.celular || '', direccion: a.direccion || '' }))}
            onClienta={c => setFormData(prev => ({ ...prev, quinceanera_name: c.clienta_nombre, fecha_evento: prev.fecha_evento || c.fecha_evento }))} />
          {/* SECCIÓN 1: DATOS BÁSICOS */}
          <section className="space-y-6">
            <h2 className="text-2xl font-bold border-b border-gray-200 pb-2 text-gray-800 flex items-center gap-2">
              <User className="text-rose-500" /> Información Cliente
            </h2>
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
              <div className="space-y-1">
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                  <MapPin className="w-4 h-4 text-rose-500" /> Sede <span className="text-rose-500">*</span>
                </label>
                <select
                  name="sede_id"
                  value={formData.sede_id}
                  onChange={(e) => {
                    const selected = sedesList.find(s => s.id === e.target.value);
                    setFormData(prev => ({ ...prev, sede_id: e.target.value, sede: selected?.nombre || '' }));
                  }}
                  className="w-full bg-gray-50 border border-gray-200 text-gray-900 rounded-xl px-4 py-3 font-bold focus:ring-2 focus:ring-rose-300"
                  required
                >
                  <option value="">Selecciona Sede...</option>
                  {sedesList.filter(s => !misSedes.length || misSedes.includes(s.id) || s.id === formData.sede_id).map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-2">
                  <Briefcase className="w-4 h-4 text-rose-500" /> Asesora Responsable <span className="text-rose-500">*</span>
                </label>
                <select
                  name="asesora_id"
                  value={formData.asesora_id}
                  onChange={(e) => {
                    const selected = asesorasList.find(a => a.id === e.target.value);
                    setFormData(prev => ({ ...prev, asesora_id: e.target.value, asesora: selected?.nombre_completo || '' }));
                  }}
                  disabled={!formData.sede_id}
                  className="w-full bg-gray-50 border border-gray-200 text-gray-900 rounded-xl px-4 py-3 font-bold focus:ring-2 focus:ring-rose-300 disabled:opacity-50"
                  required
                >
                  {!formData.sede_id ? (
                    <option value="">Selecciona primero una sede</option>
                  ) : asesorasFiltradas.length === 0 ? (
                    <option value="">No hay asesoras registradas en esta sede</option>
                  ) : (
                    <>
                      <option value="">Selecciona Asesora...</option>
                      {asesorasFiltradas.map(a => (
                        <option key={a.id} value={a.id}>{a.nombre_completo}</option>
                      ))}
                    </>
                  )}
                </select>
              </div>
              <div className="space-y-1">
                <label className="text-sm font-semibold text-gray-700 flex items-center gap-2"><FileText className="w-4 h-4 text-rose-500" /> Tipo de documento <span className="text-rose-500">*</span></label>
                <select value={formData.tipo_documento_cliente} onChange={e => setFormData(prev => ({ ...prev, tipo_documento_cliente: e.target.value, cliente_documento: NUMERIC_DOCS.includes(e.target.value) ? onlyDigits(prev.cliente_documento) : prev.cliente_documento }))} className="w-full bg-gray-50 border border-gray-200 text-gray-900 rounded-xl px-4 py-3 font-bold focus:ring-2 focus:ring-rose-300">
                  {listas.tipos_documento.map(t => <option key={t}>{t}</option>)}
                </select>
              </div>
              {renderTextInput("Número de documento", "cliente_documento", <FileText className="w-4 h-4 text-rose-500" />, "text", true)}
              {renderTextInput("Nombre Completo", "cliente_nombre", <User className="w-4 h-4 text-rose-500" />, "text", true)}
              {renderTextInput("WhatsApp", "whatsapp", <Phone className="w-4 h-4 text-rose-500" />, "tel", true)}
              {renderTextInput("Correo", "cliente_email", <Mail className="w-4 h-4 text-rose-500" />, "email", true)}
              {renderTextInput("Dirección", "direccion", <MapPin className="w-4 h-4 text-rose-500" />, "text", false)}
              {renderTextInput("Ciudad o municipio", "ciudad", <MapPin className="w-4 h-4 text-rose-500" />, "text", false)}
              {renderTextInput("Nombre de la Quinceañera", "quinceanera_name", <User className="w-4 h-4 text-emerald-500" />, "text", true, "lg:col-span-2")}
            </div>
          </section>

          {/* SECCIÓN 2: LOGÍSTICA & EVENTO */}
          <section className="space-y-6 bg-rose-50/50 p-6 rounded-2xl border border-rose-100">
            <h2 className="text-2xl font-bold border-b border-rose-200 pb-2 text-gray-800 flex items-center gap-2">
              <Calendar className="text-rose-500" /> Logística de Evento
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
              <div className="space-y-1">
                <label className="text-sm font-semibold text-gray-700">Tipo de Evento</label>
                <select name="tipo_evento" value={formData.tipo_evento} onChange={handleChange} disabled={sinPrexv} className="w-full bg-white border border-gray-200 text-gray-900 rounded-xl px-4 py-3 font-bold focus:ring-2 focus:ring-rose-300 disabled:opacity-70">
                  <option value="Evento">Evento General</option>
                  {!sinPrexv && <option value="PreXV">Sesión Pre XV</option>}
                  {!sinPrexv && <option value="Ambos">Ambos (Combo)</option>}
                </select>
                {sinPrexv && <p className="text-xs text-gray-500">Vestido de gala o de novia: no aplica PRE-XV.</p>}
              </div>

              {/* Dependencia: Fecha Evento */}
              {(formData.tipo_evento === 'Evento' || formData.tipo_evento === 'Ambos') &&
                renderTextInput("Fecha del Evento", "fecha_evento", <Calendar className="w-4 h-4 text-rose-500" />, "date", true)
              }

              {/* Dependencia: Tipo Envío */}
              {(formData.tipo_evento === 'Evento' || formData.tipo_evento === 'Ambos') && (
                <div className="space-y-1 transition-opacity">
                  <label className="text-sm font-semibold text-gray-700">Tipo Envío</label>
                  <select name="tipo_entrega" value={formData.tipo_entrega} onChange={handleChange} className="w-full bg-white border border-gray-200 text-gray-900 rounded-xl px-4 py-3 font-bold focus:ring-2 focus:ring-rose-300">
                    <option value="Local">Local (5 días bloq.)</option>
                    <option value="Nacional">Nacional (8 días bloq.)</option>
                  </select>
                </div>
              )}
            </div>

            {!sinPrexv && <PreXvFields value={{ ...prexv, fecha_pre_xv: formData.fecha_fotografia }} onChange={patch => {
              setPrexv(prev => ({ ...prev, ...patch }));
              if ('fecha_pre_xv' in patch) setFormData(prev => ({ ...prev, fecha_fotografia: patch.fecha_pre_xv || '' }));
            }} disabled={loading} />}
            {!sinPrexv && !prexv.prexv_componentes?.length && (formData.tipo_evento === 'PreXV' || formData.tipo_evento === 'Ambos') && renderTextInput('Fecha de uso del vestido PRE-XV', 'fecha_fotografia', <Calendar className="w-4 h-4" />, 'date', true)}

            <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-2">
              {renderTextInput("Cita Medidas", "cita_medidas", <Calendar className="w-4 h-4 text-rose-500" />, "date", !formData.por_agendar)}
              {renderTextInput("Prueba Final", "prueba_final", <Calendar className="w-4 h-4 text-rose-500" />, "date", !formData.por_agendar)}
              {renderTextInput("Hora cita medidas", "hora_cita_medidas", <Calendar className="w-4 h-4 text-rose-500" />, "time")}
              {renderTextInput("Hora prueba final", "hora_prueba_final", <Calendar className="w-4 h-4 text-rose-500" />, "time")}
              {renderTextInput("Entrega/Envío Vestido", "fecha_entrega", <Calendar className="w-4 h-4 text-rose-500" />, "date", !formData.por_agendar)}
            </div>
            {avisoFechasCitas(formData.cita_medidas, formData.prueba_final, formData.fecha_entrega).map(t => <p key={t} className="text-sm font-bold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">⚠️ {t}</p>)}
            <label className="flex items-start gap-2 text-sm text-gray-700">
              <input type="checkbox" className="mt-1" checked={formData.por_agendar} onChange={e => setFormData(prev => ({ ...prev, por_agendar: e.target.checked }))} />
              <span><strong>Fechas por agendar.</strong> Márcalo solo si aún no se pueden fijar; el contrato saldrá en el Inicio como «citas por agendar» hasta completarlas.</span>
            </label>
          </section>

          {/* BLOQUEO DE FECHAS ESPECIALES */}
          <section className="space-y-5 bg-amber-50/60 p-6 rounded-2xl border border-amber-200">
            <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
              <div>
                <h2 className="text-2xl font-bold border-b border-amber-200 pb-2 text-gray-800 flex items-center gap-2">
                  <Calendar className="text-amber-600" /> Bloqueo fechas especiales
                </h2>
                <p className="text-sm text-amber-800 mt-2">
                  Agrega todas las fechas adicionales que necesites. Cada fecha bloqueará automáticamente todos los vestidos vinculados a este contrato.
                </p>
              </div>
              <button type="button" onClick={addFechaBloqueoEspecial} className="shrink-0 flex items-center justify-center gap-2 bg-amber-600 text-white px-4 py-2.5 rounded-xl font-bold hover:bg-amber-700 transition-colors">
                <Plus className="w-4 h-4" /> Agregar fecha
              </button>
            </div>

            <div className="bg-white/80 border border-amber-200 rounded-xl p-4">
              <span className="text-xs uppercase tracking-wider font-black text-amber-700">Referencias que quedarán bloqueadas</span>
              <p className="mt-1 font-bold text-gray-900">
                {vestidos.filter(v => v.referencia.trim()).length > 0
                  ? vestidos.filter(v => v.referencia.trim()).map(v => v.referencia.trim().toUpperCase()).join(' · ')
                  : 'Selecciona primero los vestidos del contrato'}
              </p>
              <p className="text-xs text-gray-500 mt-1">Si agregas o cambias un vestido del contrato, estas fechas se aplicarán también a esa referencia.</p>
            </div>

            {fechasBloqueoEspecial.length === 0 ? (
              <div className="border-2 border-dashed border-amber-200 rounded-xl p-5 text-center text-sm text-amber-700">
                No hay fechas especiales agregadas.
              </div>
            ) : (
              <div className="space-y-3">
                {fechasBloqueoEspecial.map((fecha, idx) => (
                  <div key={idx} className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end bg-white p-4 rounded-xl border border-amber-200">
                    <div className="space-y-1">
                      <label className="text-sm font-semibold text-gray-700">Fecha por bloquear #{idx + 1}</label>
                      <input type="date" value={fecha} onChange={(e) => updateFechaBloqueoEspecial(idx, e.target.value)} className="w-full bg-white border border-gray-200 text-gray-900 rounded-xl px-4 py-3 font-bold focus:outline-none focus:ring-2 focus:ring-amber-300" />
                    </div>
                    <button type="button" onClick={() => removeFechaBloqueoEspecial(idx)} className="h-[50px] px-4 rounded-xl border border-red-200 bg-red-50 text-red-600 font-bold hover:bg-red-100 transition-colors flex items-center justify-center gap-2">
                      <Trash2 className="w-4 h-4" /> Quitar
                    </button>
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* SECCIÓN 3: INVENTARIO, ACCESORIOS Y ARREGLOS */}
          <section className="space-y-6">
            <h2 className="text-2xl font-bold border-b border-gray-200 pb-2 text-gray-800 flex items-center gap-2">
              <Tag className="text-rose-500" /> Vestido & Adaptaciones
            </h2>

            <div className="flex justify-between items-center mb-4 mt-2 border-b border-gray-200 pb-2">
              <h3 className="font-bold text-gray-800 text-lg flex items-center gap-2"><Tag className="w-5 h-5 text-rose-500" /> Vestidos Seleccionados</h3>
              <button type="button" onClick={addVestido} className="flex items-center gap-1 text-sm bg-rose-100 text-rose-700 px-4 py-2 rounded-lg hover:bg-rose-200 transition-colors font-bold shadow-sm border border-rose-200">
                <Plus className="w-4 h-4" /> Agregar Referencia
              </button>
            </div>

            <div className="space-y-4">

              {/* Datalist Oculto para Combobox Nativo */}
              <datalist id="vestidos-opts">
                {vestidosMaestro.map((vm, i) => (
                  <option key={i} value={vm.codigo_referencia}>{vm.nombre} ({vm.talla})</option>
                ))}
              </datalist>

              <ApartadoAviso sede={formData.sede_id || ''} codigos={vestidos.map(v => v.referencia)} fecha={formData.fecha_evento || ''} />
              {vestidos.map((v, idx) => (
                <div key={idx} className="grid grid-cols-1 md:grid-cols-2 gap-6 bg-gray-50 p-6 rounded-2xl border border-gray-200 relative group transition-all hover:border-rose-200">
                  {vestidos.length > 1 && (
                    <button type="button" onClick={() => removeVestido(idx)} title="Eliminar este vestido" className="absolute top-4 right-4 text-gray-400 hover:text-rose-600 p-2 bg-white rounded-full shadow-sm hover:shadow transition-all border border-gray-100 z-20">
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                  <div className="space-y-1 relative">
                    <label className="text-sm font-semibold text-gray-700">Buscador de Vestido *</label>
                    <div className="relative">
                      <input
                        type="text"
                        autoComplete="off"
                        placeholder={formData.sede_id ? "Busca por código o nombre..." : "⚠️ Primero elige una Sede"}
                        value={v.referencia}
                        onChange={(e) => {
                          const val = e.target.value.toUpperCase();
                          updateVestidoMulti(idx, { referencia: val });
                          const found = vestidosMaestro.find(vm =>
                            (vm.codigo || '').trim().toUpperCase() === val ||
                            (vm.nombre || '').trim().toUpperCase() === val
                          );
                          if (found) {
                            updateVestidoMulti(idx, {
                              referencia: found.codigo,
                              vestido_id: found.id
                            });
                          } else {
                            updateVestidoMulti(idx, { vestido_id: null });
                          }
                        }}
                        className={`w-full bg-white border text-gray-900 rounded-xl px-4 py-3 focus:ring-2 font-bold tracking-widest uppercase transition-all pr-10 relative z-10 ${v.referencia && !v.vestido_id
                            ? 'border-amber-400 bg-amber-50 ring-amber-100'
                            : busyVestidoIds.has(v.vestido_id || '')
                              ? (conflictSeverity === 'yellow' ? 'border-amber-400 ring-amber-100 bg-amber-50' : 'border-rose-500 ring-rose-200 bg-rose-50')
                              : 'border-gray-200 focus:ring-rose-300'
                          }`}
                      />
                      <div className="absolute right-3 top-1/2 -translate-y-1/2 flex items-center gap-2 z-20 pointer-events-none">
                        {loadingVestidos ? (
                          <Loader2 className="w-4 h-4 text-rose-400 animate-spin" />
                        ) : v.vestido_id ? (
                          <CheckCircle2 className="w-5 h-5 text-emerald-500" />
                        ) : (
                          <div className="w-5 h-5 border-2 border-gray-200 border-dashed rounded-full" />
                        )}
                      </div>
                    </div>

                    {/* Resultados de búsqueda rápidos */}
                    {/* Alerta de inventario vació (Opcional, mantenemos por si acaso pero limpio) */}

                    {v.referencia.length > 1 && !v.vestido_id && vestidosMaestro.length > 0 && (
                      <div className="absolute left-0 right-0 top-full mt-1 bg-white border border-gray-200 rounded-xl shadow-2xl z-50 max-h-48 overflow-y-auto animate-in slide-in-from-top-2 duration-200">
                        {vestidosMaestro
                          .filter(vm =>
                            (vm.codigo || '').toLowerCase().includes(v.referencia.toLowerCase()) ||
                            (vm.nombre || '').toLowerCase().includes(v.referencia.toLowerCase())
                          )
                          .slice(0, 8)
                          .map((vm) => (
                            <button
                              key={vm.id}
                              type="button"
                              onMouseDown={(e) => {
                                e.preventDefault();
                                if (busyVestidoIds.has(vm.id)) {
                                  setConflictDressCode(vm.codigo);
                                  setShowConflictModal(true);
                                  return;
                                }
                                updateVestidoMulti(idx, {
                                  referencia: vm.codigo,
                                  vestido_id: vm.id,
                                  tipo: vm.categoria || 'XV'
                                });
                                // --- PRECIO DINÁMICO ---
                                if (!formData.valor_total && vm.precio_sugerido) {
                                  setFormData(prev => ({ ...prev, valor_total: vm.precio_sugerido.toString() }));
                                  toast.success(`Precio base aplicado: $${vm.precio_sugerido.toLocaleString()}`);
                                }
                                // --- ALERTA CROSS-BRANCH ---
                                if (vm.sede_actual_id !== formData.sede_id) {
                                  setCrossBranchWarning({ active: true, origin: vm.sedes?.nombre || 'Otra Sede', codigo: vm.codigo });
                                } else {
                                  setCrossBranchWarning({ active: false, origin: '', codigo: '' });
                                }
                                setLoadingVestidos(false);
                              }}
                              onClick={() => {
                                if (busyVestidoIds.has(vm.id)) {
                                  setConflictDressCode(vm.codigo);
                                  setShowConflictModal(true);
                                  return;
                                }
                                updateVestidoMulti(idx, {
                                  referencia: vm.codigo,
                                  vestido_id: vm.id
                                });
                                if (!formData.valor_total && vm.precio_sugerido) {
                                  setFormData(prev => ({ ...prev, valor_total: vm.precio_sugerido.toString() }));
                                }
                                if (vm.sede_actual_id !== formData.sede_id) {
                                  setCrossBranchWarning({ active: true, origin: vm.sedes?.nombre || 'Otra Sede', codigo: vm.codigo });
                                } else {
                                  setCrossBranchWarning({ active: false, origin: '', codigo: '' });
                                }
                                setLoadingVestidos(false);
                              }}
                              className="w-full text-left px-4 py-3 hover:bg-rose-50 flex justify-between items-center border-b border-gray-50 last:border-none transition-colors cursor-pointer"
                            >
                              <div className="flex flex-col">
                                <span className="font-black text-gray-900 truncate uppercase">
                                  {vm.codigo} - {vm.sedes?.nombre || formData.sede}
                                </span>
                                <span className="text-[9px] text-gray-400 font-bold uppercase">{vm.talla} | {vm.color}</span>
                                {busyVestidoIds.has(vm.id) && (
                                  <span className="text-[8px] bg-rose-100 text-rose-700 px-1.5 py-0.5 rounded mt-1 font-black inline-block w-fit">CONOCER DISPONIBILIDAD</span>
                                )}
                              </div>
                              <span className={`text-[8px] px-2 py-1 rounded-md font-black border ${busyVestidoIds.has(vm.id) ? 'bg-amber-50 text-amber-700 border-amber-100' : 'bg-emerald-50 text-emerald-700 border-emerald-100'
                                }`}>
                                {busyVestidoIds.has(vm.id) ? 'RESERVADO' : 'DISPONIBLE'}
                              </span>
                            </button>
                          ))
                        }
                        {vestidosMaestro.filter(vm =>
                          (vm.codigo || '').toLowerCase().includes(v.referencia.toLowerCase()) ||
                          (vm.nombre || '').toLowerCase().includes(v.referencia.toLowerCase())
                        ).length === 0 && (
                            <div className="p-4 text-center">
                              <p className="text-xs text-gray-400 font-bold italic">No se encontraron coincidencias exactas.</p>
                            </div>
                          )}
                      </div>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-semibold text-gray-700">Clasificación / Uso</label>
                    <select value={v.tipo} onChange={(e) => updateVestido(idx, 'tipo', e.target.value)} className="w-full bg-white border border-gray-200 text-gray-900 rounded-xl px-4 py-3 focus:ring-2 focus:ring-rose-300 font-medium h-[50px]">
                      <option value="XV">XV Años</option>
                      <option value="Gala">Gala</option>
                      <option value="Cambio">Vestido Retoque / Cambio</option>
                      <option value="Novia">Novia</option>
                      <option value="Invitada">Invitada General</option>
                    </select>
                  </div>
                  {vestidos.length > 1 && (
                    <div className="md:col-span-2 space-y-1">
                      <label className="text-sm font-semibold text-gray-700">Valor de este vestido *</label>
                      <input type="number" min={0} value={v.valor ?? ''} onChange={(e) => updateVestido(idx, 'valor', e.target.value)} className="w-full bg-white border border-gray-200 text-gray-900 rounded-xl px-4 py-3 focus:ring-2 focus:ring-rose-300 font-medium" placeholder="Ej: 1000000" />
                      <p className="text-xs text-gray-500">Con varios vestidos, cada uno sale en la factura de Siigo con su valor. La suma debe ser igual al Valor Alquiler Base.</p>
                    </div>
                  )}
                  <div className="md:col-span-2 space-y-1">
                    <label className="text-sm font-semibold text-gray-700">Observaciones del Estado o Entrega</label>
                    <textarea value={v.observaciones} onChange={(e) => updateVestido(idx, 'observaciones', e.target.value)} className="w-full bg-white border border-gray-200 text-gray-900 rounded-xl px-4 py-3 focus:ring-2 focus:ring-rose-300 transition-all focus:bg-white" rows={2} placeholder="Ej: Talla ajustable, requiere tintorería express..."></textarea>
                  </div>
                </div>
              ))}
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              {/* Accesorios */}
              <div className="space-y-3">
                <h3 className="font-bold text-gray-800 text-lg flex items-center gap-2"><Briefcase className="w-4 h-4 text-rose-500" /> Accesorios Incluidos</h3>
                <div className="grid grid-cols-2 gap-3 p-4 border border-gray-200 rounded-xl bg-white shadow-sm">
                  {listas.accesorios.map(k => {
                    const items = accesoriosSeleccionados.map(leerAccesorio).filter(x => x.nombre === k);
                    const actual = items.reduce((t, x) => t + x.cantidad, 0);
                    const ref = items.map(x => x.ref).find(Boolean) || '';
                    const poner = (v: number, rf = ref) => setAccesoriosSeleccionados(prev => [...prev.filter(a => leerAccesorio(a).nombre !== k), ...(v > 0 ? [`${k}: ${v}${rf.trim() ? ` · Ref ${rf.trim()}` : ''}`] : [])]);
                    return (
                      <div key={k} className="space-y-1">
                        <label className="flex items-center justify-between gap-2 text-sm font-medium text-gray-700">
                          <span>{k}</span>
                          <input type="number" min="0" max="20" aria-label={`Cantidad de ${k}`} value={actual || ''} placeholder="0" onChange={e => poner(Math.min(20, Math.max(0, Number(e.target.value) || 0)))} className="w-16 bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-right" />
                        </label>
                        {actual > 0 && <input type="text" maxLength={40} aria-label={`Referencia de ${k}`} value={ref} placeholder="Referencia (opcional)" onChange={e => poner(actual, e.target.value.replace(/[·,]/g, ''))} className="w-full bg-gray-50 border border-gray-200 rounded-lg px-2 py-1 text-xs" />}
                      </div>
                    );
                  })}
                  {accesoriosSeleccionados.filter(a => !listas.accesorios.includes(leerAccesorio(a).nombre)).length > 0 && <p className="col-span-2 text-xs text-gray-400">Registrados antes: {accesoriosSeleccionados.filter(a => !listas.accesorios.includes(leerAccesorio(a).nombre)).join(', ')}</p>}
                  <p className="col-span-2 text-xs text-gray-400">Cantidad en 0 = no incluido. Con cantidad, escribe la referencia de la pieza (cancán, corona…). La lista se edita en Configuración base › Listas.</p>
                </div>
              </div>

              {/* Arreglos */}
              <div className="space-y-3">
                <div className="flex justify-between items-center">
                  <h3 className="font-bold text-gray-800 text-lg flex items-center gap-2"><Scissors className="w-4 h-4 text-rose-500" /> Módulo Arreglos</h3>
                  <button type="button" onClick={addArreglo} className="flex items-center gap-1 text-sm bg-rose-100 text-rose-700 px-3 py-1.5 rounded-lg hover:bg-rose-200 transition-colors font-bold shadow-sm">
                    <Plus className="w-4 h-4" /> Fila
                  </button>
                </div>
                {arreglos.length === 0 ? (
                  <p className="text-sm text-gray-400 italic text-center py-4 border-2 border-dashed rounded-xl">Sin arreglos cobrados adicionales.</p>
                ) : (
                  <div className="space-y-2">
                    {arreglos.map((arr, idx) => (
                      <div key={idx} className="flex gap-2 items-center bg-white p-2 border border-gray-200 rounded-xl shadow-sm">
                        <input type="text" placeholder="Ej. Dobladillo" value={arr.tipo} onChange={(e) => updateArreglo(idx, 'tipo', e.target.value)} className="w-1/3 p-2 bg-gray-50 rounded-lg text-sm border-gray-200 outline-none focus:ring-1 focus:ring-rose-300" />
                        <input type="text" placeholder="5 cm" value={arr.cm} onChange={(e) => updateArreglo(idx, 'cm', e.target.value)} className="w-1/4 p-2 bg-gray-50 rounded-lg text-sm border-gray-200 outline-none focus:ring-1 focus:ring-rose-300" />
                        <input type="text" inputMode="numeric" placeholder="$ Precio" value={moneyShow(arr.precio)} onChange={(e) => updateArreglo(idx, 'precio', moneyValue(e.target.value))} className="w-1/3 p-2 bg-gray-50 rounded-lg text-sm border-gray-200 outline-none font-bold text-rose-700 focus:ring-1 focus:ring-rose-300" />
                        <button type="button" onClick={() => removeArreglo(idx)} className="p-2 text-red-400 hover:text-red-600 bg-red-50 hover:bg-red-100 rounded-lg transition-colors"><Trash2 className="w-4 h-4" /></button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* SECCIÓN 4: FINANZAS Y GARANTÍA */}
          <section className="space-y-6">
            <h2 className="text-2xl font-bold border-b border-gray-200 pb-2 text-gray-800 flex items-center gap-2">
              <DollarSign className="text-emerald-500" /> Finanzas & Depósitos
            </h2>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-8">
              {/* Costos Centrales */}
              <div className="bg-emerald-50/50 p-6 rounded-2xl border border-emerald-100 shadow-sm space-y-5">
                <div className="grid grid-cols-2 gap-4">
                  {renderTextInput("Valor Alquiler Base", "valor_total", <DollarSign className="w-4 h-4 text-emerald-600" />, "number", true)}
                  {vestidos.length > 1 && (() => { const suma = vestidos.reduce((t, x) => t + valorDe(x), 0); const ok = suma === valorAlquilerNum; return (
                    <div className={`col-span-2 text-xs font-semibold rounded-lg px-3 py-2 ${ok ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'}`}>
                      Valores por vestido: {vestidos.map((x, i) => `${x.referencia || `Vestido ${i + 1}`} $${valorDe(x).toLocaleString('es-CO')}`).join(' + ')} = ${suma.toLocaleString('es-CO')} {ok ? '✓ cuadra con el Valor Alquiler Base' : '· debe sumar el Valor Alquiler Base'}
                    </div>); })()}
                  <div className="col-span-2">
                    <ContratoConceptos lineas={conceptosLineas} onChange={cambiarConceptos} />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-4 mt-4">
                  <div className="space-y-1 col-span-2">
                    <label className="text-sm font-semibold text-gray-600 flex items-center gap-2 px-1">Costo Arreglos (+)</label>
                    <div className="w-full bg-white border border-gray-200 text-gray-900 rounded-xl px-4 py-3 font-bold text-lg opacity-80 cursor-not-allowed">
                      $ {totalArreglos.toLocaleString('es-CO')}
                    </div>
                  </div>
                </div>

                {!isEditMode && (() => {
                  const eligible = promos.filter(p => p.id === promoId || promoFit(p));
                  const off = promoPicked && !promoSel;
                  return <div className="p-4 bg-white border border-rose-100 rounded-xl shadow-sm space-y-2">
                    <label className="text-sm font-semibold text-gray-700 flex items-center gap-2"><Tag className="w-4 h-4 text-rose-500" /> Promoción</label>
                    <select value={promoId} onChange={e => setPromoId(e.target.value)} className="w-full bg-gray-50 border border-gray-200 text-gray-900 rounded-xl px-4 py-2.5 font-medium">
                      <option value="">Sin promoción</option>
                      {eligible.map(p => <option key={p.id} value={p.id}>{p.nombre} · {promoBenefit(p)}</option>)}
                    </select>
                    {promoSel && <p className="text-xs text-gray-600">{promoSel.condiciones}</p>}
                    {off && <p className="text-xs font-bold text-amber-700">La promoción no aplica a la sede o a los vestidos seleccionados.</p>}
                    {descuentoPromo > 0 && <p className="text-rose-600 text-[11px] font-bold uppercase tracking-wider">Descuento promoción: -{cop(descuentoPromo)}</p>}
                  </div>;
                })()}

                
                <div className="grid grid-cols-2 gap-4 items-end">
                  {renderTextInput("Abono Inicial", "anticipo", <DollarSign className="w-4 h-4 text-emerald-600" />, "number", true)}
                  <div className="p-3 bg-white rounded-xl shadow-inner border border-rose-200 text-center relative overflow-hidden group">
                    <span className="text-xs font-bold text-gray-400 uppercase tracking-wider block mb-1">Saldo Final Real</span>
                    <span className="text-2xl font-black text-rose-600">${saldoCalc.toLocaleString('es-CO')}</span>
                    <div className="absolute inset-x-0 bottom-0 h-1 bg-rose-500"></div>
                  </div>
                </div>

                {!isEditMode && (parseFloat(String(formData.anticipo).replace(/[^0-9.-]+/g, "")) || 0) > 0 && (
                  <PaymentSupportUpload
                    sedeId={formData.sede_id}
                    value={anticipoSoportes}
                    onChange={setAnticipoSoportes}
                    onBusyChange={setSubiendoSoporte}
                    help="Comprobante de la transferencia o del pago. Obligatorio, o márcalo para adjuntarlo después."
                    required={!soporteDespues}
                    missingMessage="Falta el soporte de ingreso. Adjunta el comprobante del anticipo para poder guardar el contrato."
                  />
                )}
                {!isEditMode && (parseFloat(String(formData.anticipo).replace(/[^0-9.-]+/g, "")) || 0) > 0 && !anticipoSoportes.length && (
                  <label className="flex items-start gap-2 text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
                    <input type="checkbox" className="mt-0.5" checked={soporteDespues} onChange={e => setSoporteDespues(e.target.checked)} />
                    <span>El soporte lo adjunto después (desde el contrato o Cierres de caja). La caja de hoy no se podrá cerrar hasta adjuntarlo.</span>
                  </label>
                )}

                <div className="pt-2 border-t border-emerald-200/50">
                  <h3 className="font-bold text-gray-700 mb-2 text-sm">Métodos de Pago Utilizados (Abono)</h3>
                  <div className="flex flex-wrap gap-2">
                    {Array.from(new Set([...listas.contrato_medios_pago, ...metodosPago])).map(mp => (
                      <label key={mp} className="flex items-center gap-1.5 bg-white px-3 py-1.5 rounded-lg border border-gray-200 text-sm font-semibold cursor-pointer hover:border-emerald-300 transition-colors">
                        <input type="checkbox" checked={metodosPago.includes(mp)} onChange={() => handleCheckboxArray(mp, metodosPago, setMetodosPago)} className="w-4 h-4 accent-emerald-500" /> {mp}
                      </label>
                    ))}
                  </div>
                  {!isEditMode && metodosPago.length > 1 && (parseFloat(String(formData.anticipo).replace(/[^0-9.-]+/g, "")) || 0) > 0 && (
                    <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-2">
                      <p className="sm:col-span-2 text-xs font-semibold text-emerald-800">¿Cuánto pagó con cada medio? Deben sumar el abono.</p>
                      {metodosPago.map(mp => (
                        <label key={mp} className="text-sm font-semibold text-gray-700">{mp}
                          <input type="text" inputMode="numeric" value={moneyShow(montosMedios[mp])} onChange={e => setMontosMedios(prev => ({ ...prev, [mp]: moneyValue(e.target.value) }))} placeholder="0" className="w-full mt-1 bg-white border border-gray-200 text-gray-900 rounded-lg px-3 py-2" />
                        </label>
                      ))}
                    </div>
                  )}
                </div>
              </div>

              <div className="lg:col-span-2"><ContractRetabloSection contractId={editingContractId} value={retablo} onChange={setRetablo} onLoaded={setHadRetablo} /></div>
              {/* Info Garante */}
              <div className="bg-gray-50 p-6 rounded-2xl border border-gray-200 shadow-sm space-y-4">
                <div className="flex items-center gap-2 text-gray-800 mb-2 border-b border-gray-200 pb-2">
                  <ShieldCheck className="w-5 h-5 text-gray-500" />
                  <h3 className="font-bold">Datos Cuenta Bancaria (Devolución Garantía)</h3>
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div className="col-span-2 space-y-1">
                    <label htmlFor="valor_deposito" className="text-sm font-semibold text-gray-700">Valor del depósito de garantía</label>
                    <input id="valor_deposito" name="valor_deposito" type="text" inputMode="numeric" value={moneyShow(formData.valor_deposito)} onChange={(e) => setFormData(prev => ({ ...prev, valor_deposito: moneyValue(e.target.value) }))} disabled={isEditMode && !canFixInitial} title={isEditMode && !canFixInitial ? 'El depósito de un contrato pactado se gestiona desde Depósitos y devoluciones.' : undefined} placeholder="0" className="w-full bg-white border border-gray-200 text-gray-900 rounded-xl px-4 py-3 disabled:opacity-60 disabled:cursor-not-allowed" />
                    {canFixInitial && (Number(formData.anticipo || 0) !== Number(editingSnapshot?.anticipo || 0) || Number(formData.valor_deposito || 0) !== Number(editingSnapshot?.valor_deposito || 0)) && (
                      <label className="block text-sm font-semibold text-amber-800">Motivo de la corrección del abono inicial / depósito (obligatorio)
                        <input value={motivoValores} onChange={e => setMotivoValores(e.target.value)} maxLength={500} placeholder="Explica por qué se corrige el valor" className="w-full mt-1 bg-white border border-amber-300 text-gray-900 rounded-xl px-4 py-3" />
                      </label>
                    )}
                    {depositoSugerido !== null && !isEditMode && (
                      <div className="flex flex-wrap items-center gap-3 bg-emerald-50 border border-emerald-200 rounded-xl px-4 py-2 text-sm text-emerald-800">
                        <span>Depósito sugerido según la tabla: <b>{new Intl.NumberFormat('es-CO', { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(depositoSugerido)}</b></span>
                        {Number(formData.valor_deposito) !== depositoSugerido && <button type="button" onClick={() => setFormData(prev => ({ ...prev, valor_deposito: String(depositoSugerido) }))} className="px-3 py-1 rounded-lg bg-emerald-600 text-white font-bold text-xs">Usar este valor</button>}
                      </div>
                    )}
                    <p className="text-sm text-emerald-700">Registra el valor PACTADO del depósito. No se suma al alquiler ni al abono. Cuando la clienta lo pague (completo o por partes), regístralo en Depósitos › «Pago de depósito»: ahí se genera su recibo en Siigo. El vestido solo se entrega con el depósito pagado.</p>
                  </div>
                  <div className="space-y-1">
                    <label className="text-sm font-semibold text-gray-700">¿Cómo se devuelve?</label>
                    <select value={formData.deposito_banco === DEVOLUCION_EFECTIVO ? 'efectivo' : 'cuenta'} onChange={e => setFormData(prev => ({ ...prev, deposito_banco: e.target.value === 'efectivo' ? DEVOLUCION_EFECTIVO : '', deposito_tipo_cuenta: e.target.value === 'efectivo' ? '' : prev.deposito_tipo_cuenta, deposito_numero: e.target.value === 'efectivo' ? '' : prev.deposito_numero }))} className="w-full bg-white border border-gray-200 text-gray-900 rounded-xl px-4 py-3 font-medium">
                      <option value="cuenta">A una cuenta o llave</option>
                      <option value="efectivo">En efectivo en la tienda</option>
                    </select>
                  </div>
                  {formData.deposito_banco !== DEVOLUCION_EFECTIVO && (['banco', 'tipo_cuenta'] as const).map(lista => {
                    const field = lista === 'banco' ? 'deposito_banco' : 'deposito_tipo_cuenta';
                    const opciones = [...listas[lista], ...(formData[field] && !listas[lista].includes(formData[field]) ? [formData[field]] : [])];
                    return (
                      <div key={lista} className="space-y-1">
                        <label className="text-sm font-semibold text-gray-700 flex items-center justify-between gap-2">{lista === 'banco' ? 'Banco' : 'Tipo de cuenta'}
                          {String(userRole).toLowerCase() === 'admin' && <button type="button" onClick={() => void editarLista(lista)} className="text-[10px] font-black uppercase text-rose-500 hover:underline">Editar lista</button>}
                        </label>
                        <select value={formData[field]} onChange={e => setFormData(prev => ({ ...prev, [field]: e.target.value }))} className="w-full bg-white border border-gray-200 text-gray-900 rounded-xl px-4 py-3 font-medium focus:ring-2 focus:ring-rose-300">
                          <option value="">Selecciona…</option>
                          {lista === 'tipo_cuenta' ? <AccountTypeOptions base={listas.tipo_cuenta} current={formData[field]} /> : opciones.map(o => <option key={o}>{o}</option>)}
                        </select>
                      </div>
                    );
                  })}
                  {formData.deposito_banco !== DEVOLUCION_EFECTIVO && renderTextInput(accountLabel(formData.deposito_tipo_cuenta, "N° Cuenta"), "deposito_numero", null, "text", false, "bg-white")}
                  <div className="space-y-1">
                    <label className="text-sm font-semibold text-gray-700">Tipo de documento del titular</label>
                    <select value={formData.tipo_documento_titular} onChange={e => setFormData(prev => ({ ...prev, tipo_documento_titular: e.target.value, documento_titular: NUMERIC_DOCS.includes(e.target.value) ? onlyDigits(prev.documento_titular) : prev.documento_titular }))} className="w-full bg-white border border-gray-200 text-gray-900 rounded-xl px-4 py-3 font-medium focus:ring-2 focus:ring-rose-300">
                      {listas.tipos_documento.map(t => <option key={t}>{t}</option>)}
                    </select>
                  </div>
                  {renderTextInput("Documento del titular", "documento_titular", null, "text", false, "bg-white")}
                  {renderTextInput("Titular Cta", "deposito_titular", null, "text", false, "bg-white")}
                </div>
                <p className="text-xs text-gray-400 font-medium italic mt-2 text-center">
                  La devolución se programa en 72hrs previa inspección.
                </p>
              </div>
            </div>
          </section>

          {/* Alerta de Conflicto de Sede (Cross-Branch) */}
          {crossBranchWarning.active && (
            <div className="bg-orange-50 border border-orange-200 rounded-2xl p-6 flex flex-col md:flex-row items-center justify-between gap-4 shadow-sm animate-in zoom-in-95 duration-200">
              <div className="flex items-center gap-4">
                <div className="w-12 h-12 bg-orange-500 rounded-full flex items-center justify-center shrink-0 shadow-lg shadow-orange-200">
                  <MapPin className="w-6 h-6 text-white" />
                </div>
                <div>
                  <h3 className="font-black text-orange-900 text-lg uppercase tracking-tight">⚠️ Cruce de Sedes Detectado</h3>
                  <p className="text-orange-800 font-medium text-sm">
                    El vestido <span className="font-bold">{crossBranchWarning.codigo}</span> está ubicado físicamente en <span className="font-black">{crossBranchWarning.origin}</span>.
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-3 w-full md:w-auto">
                {(userRole === 'admin' || adminAuthorizedTransfer) ? (
                  <div className="flex items-center gap-2 bg-emerald-100 text-emerald-800 px-4 py-3 rounded-xl font-bold text-sm shadow-inner uppercase tracking-wider">
                    <CheckCircle2 className="w-5 h-5" /> Traslado Autorizado
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAdminAuthorizedTransfer(true)}
                    className="w-full md:w-auto px-6 py-3 bg-orange-600 hover:bg-orange-700 text-white font-black rounded-xl shadow-xl shadow-orange-200 transition-all active:scale-95 text-sm uppercase tracking-wider flex items-center gap-2"
                  >
                    <ShieldCheck className="w-4 h-4" /> Autorizar Traslado
                  </button>
                )}
              </div>
            </div>
          )}

          {/* CLÁUSULA DÉCIMO SÉPTIMA: USO DE IMAGEN */}
          <section className="bg-white p-6 rounded-3xl border-2 border-rose-100 shadow-sm space-y-4 animate-in fade-in slide-in-from-bottom-4 duration-500 mt-6">
            <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
              <div className="space-y-1 flex-1">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 bg-rose-100 rounded-lg flex items-center justify-center">
                    <Camera className="w-5 h-5 text-rose-600" />
                  </div>
                  <h3 className="font-black text-gray-900 uppercase tracking-tight">Autorización de Uso de Imagen</h3>
                </div>
                <p className="text-xs text-gray-500 leading-relaxed font-medium mt-2">
                  EL CONTRATANTE/ARRENDATARIO, y LA QUINCEAÑERA, autorizan el uso de su imagen y datos personales en cualquier material publicitario, promocional y de marketing (Redes Sociales, Medios impresos, Medios audiovisuales). Válido por 10 años. Renuncian a compensación.
                </p>
              </div>

              <div className="flex flex-col items-end gap-2 shrink-0">
                <label className="relative inline-flex items-center cursor-pointer group">
                  <input
                    type="checkbox"
                    className="sr-only peer"
                    checked={formData.autoriza_uso_imagen}
                    onChange={(e) => setFormData({ ...formData, autoriza_uso_imagen: e.target.checked })}
                  />
                  <div className="w-14 h-7 bg-gray-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-0.5 after:left-[4px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-6 after:w-6 after:transition-all peer-checked:bg-rose-500 shadow-inner"></div>
                </label>
                <span className={`text-[10px] font-black uppercase tracking-widest ${formData.autoriza_uso_imagen ? 'text-rose-600' : 'text-gray-400'}`}>
                  {formData.autoriza_uso_imagen ? 'Aprobado (Cláusula 17)' : 'No Autorizado'}
                </span>
              </div>
            </div>
          </section>

          {!isEditMode && <DataAuthorization documento={formData.cliente_documento} telefono={formData.whatsapp} value={dataAuth} onChange={setDataAuth} onState={setDataAuthState} />}

          {!isEditMode && <section className="space-y-1">
            <label htmlFor="fecha_elaboracion" className="text-sm font-semibold text-gray-700">Fecha de elaboración del contrato <span className="text-rose-500">*</span></label>
            <input id="fecha_elaboracion" name="fecha_elaboracion" type="date" required max={hoyElab} value={formData.fecha_elaboracion}
              onKeyDown={e => { if (e.key !== 'Tab') e.preventDefault(); }} onClick={e => { try { e.currentTarget.showPicker(); } catch { /* older browsers open it on their own */ } }}
              onChange={e => setFormData(prev => ({ ...prev, fecha_elaboracion: e.target.value }))}
              className="w-full bg-gray-50 border border-gray-200 text-gray-900 rounded-xl px-4 py-3 font-bold focus:ring-2 focus:ring-rose-300 cursor-pointer" />
            <p className="text-xs text-gray-500">Escógela en el calendario (hoy o una fecha pasada, nunca futura). Es la fecha del contrato y de su factura.</p>
          </section>}

          {/* Factura al final, junto a los pagos (sigue obligatoria) */}
          {siigoFactura.activa && !isEditMode ? <section className="space-y-3 rounded-2xl border border-indigo-100 bg-indigo-50/50 p-4">
            <p className="text-sm font-semibold text-indigo-900">Factura en Siigo (automática)</p>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="text-xs font-bold text-gray-600">Tipo de factura
                <select className="mt-1 w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-sm" value={siigoFactura.tipo_factura} onChange={e => setSiigoFactura(v => ({ ...v, tipo_factura: e.target.value }))}>
                  <option value="electronica">Factura electrónica</option><option value="ingreso">Factura de ingreso (no va a la DIAN)</option></select></label>
              <label className="text-xs font-bold text-gray-600">Tipo de venta
                <select className="mt-1 w-full bg-white border border-gray-200 rounded-xl px-3 py-2 text-sm" value={siigoFactura.tipo_venta} onChange={e => setSiigoFactura(v => ({ ...v, tipo_venta: e.target.value }))}>
                  <option value="alquiler">Servicio de alquiler</option><option value="venta">Venta</option></select></label>
            </div>
            <p className="text-xs text-gray-500">Al guardar, el ERP crea la factura en Siigo para la clienta nacional (a crédito por el valor del contrato); cada abono sale como recibo de caja y el número de factura llega solo. Siigo la envía al correo de la clienta.</p>
          </section> :
          <section className="space-y-3">
            <label htmlFor="numero_factura" className="text-sm font-semibold text-gray-700">
              Factura <span className="text-rose-500">*</span>
            </label>
            <input id="numero_factura" name="numero_factura" type="text" required
              aria-required="true" aria-describedby="invoice-help"
              value={siigoFactura.activa && formData.numero_factura === 'SIIGO-PENDIENTE' ? 'Pendiente: lo asigna Siigo' : formData.numero_factura}
              readOnly={siigoFactura.activa}
              title={siigoFactura.activa ? 'Lo asigna Siigo: no se escribe en el ERP.' : undefined}
              onChange={(e) => { if (!siigoFactura.activa) setFormData(prev => ({ ...prev, numero_factura: e.target.value })); }}
              placeholder="Número de factura"
              className="w-full bg-gray-50 border border-gray-200 text-gray-900 rounded-xl px-4 py-3 font-bold focus:ring-2 focus:ring-rose-300" />
            <p id="invoice-help" className="text-xs text-gray-500">
              {isEditMode && siigoFactura.activa
                ? 'El número de factura lo asigna Siigo y no se escribe en el ERP. Si cambias el valor, el ERP hace la nota crédito o la factura adicional en Siigo.'
                : isEditMode
                ? 'Edición administrativa del contrato existente. El número de contrato, firma y estado actual se conservarán.'
                : 'El número de factura es obligatorio para guardar y generar el contrato.'}
            </p>
          </section>}

          {/* Submit */}
          <div className="pt-6 border-t border-gray-200">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <button
                type="button"
                onClick={handleBack}
                className="w-full py-4 px-6 bg-white hover:bg-gray-50 text-gray-400 hover:text-gray-600 font-black text-lg transition-all rounded-2xl border-2 border-gray-100 flex items-center justify-center gap-2 shadow-sm uppercase tracking-widest"
              >
                <XCircle className="w-5 h-5" /> Cancelar
              </button>

              <button
                type="button"
                onClick={handleSubmit}
                disabled={
                  loading ||
                  subiendoSoporte ||
                  (!isEditMode && (parseFloat(String(formData.anticipo).replace(/[^0-9.-]+/g, "")) || 0) > 0 && !anticipoSoportes.length && !soporteDespues) ||
                  // An empty dress slot does not block a service-only contract (e.g. only makeup and hairstyle).
                  vestidos.some(v => (v.vestido_id || v.referencia.trim()) && (!v.vestido_id || busyVestidoIds.has(v.vestido_id || ''))) ||
                  (crossBranchWarning.active && !adminAuthorizedTransfer && userRole !== 'admin')
                }
                className="w-full relative overflow-hidden group rounded-2xl p-4 shadow-xl shadow-rose-200 text-white font-black text-xl transition-all disabled:opacity-50 disabled:grayscale disabled:cursor-not-allowed hover:scale-[1.01]"
              >
                <div className="absolute inset-0 bg-gradient-to-r from-rose-500 to-rose-600 group-hover:from-rose-600 group-hover:to-rose-700 transition-colors"></div>
                <div className="relative z-10 flex items-center justify-center gap-3">
                  {loading
                    ? <span className="animate-pulse">{isEditMode ? 'Guardando Cambios...' : 'Validando Logística...'}</span>
                    : <><Save className="w-6 h-6" /> {isEditMode ? 'Guardar Cambios del Contrato' : 'Procesar y Generar Contrato'}</>}
                </div>
              </button>
            </div>
          </div>

          {verificar && (() => {
            const num = (v: unknown) => parseFloat(String(v ?? '').replace(/[^0-9.-]+/g, '')) || 0;
            const cop = (v: unknown) => `$${num(v).toLocaleString('es-CO')}`;
            const fd = (v: string) => v ? v.split('-').reverse().join('/') : '—';
            const filas: [string, string][] = [
              ['Clienta', `${formData.cliente_nombre || '—'} · ${formData.tipo_documento_cliente} ${formData.cliente_documento || '—'}`],
              ['WhatsApp y correo', `${formData.whatsapp || '—'} · ${formData.cliente_email || 'sin correo'}`],
              ['Vestidos', vestidos.map(v => v.referencia || '').filter(Boolean).join(', ') || '—'],
              ['Fecha del evento', fd(formData.fecha_evento)],
              ['Medidas · prueba · entrega', formData.por_agendar ? 'Por agendar' : `${fd(formData.cita_medidas)} · ${fd(formData.prueba_final)} · ${fd(formData.fecha_entrega)}`],
              ['Valor del alquiler', cop(formData.valor_total)],
              ['Servicios adicionales', cop(formData.servicios_adicionales)],
              ['Abono', cop(formData.anticipo)],
              ['Depósito pactado', cop(formData.valor_deposito)],
              ...(!isEditMode ? [['Fecha de elaboración', fd(formData.fecha_elaboracion)] as [string, string]] : []),
            ];
            return <div role="dialog" aria-modal="true" aria-labelledby="verificar-titulo" className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
              <div className="bg-white rounded-3xl w-full max-w-lg max-h-[90vh] overflow-y-auto p-6 space-y-4">
                <h2 id="verificar-titulo" className="text-lg font-black text-gray-900">Verificación final antes de guardar</h2>
                <p className="text-sm text-gray-600">Revisa cada dato. Después de guardar, los cambios quedan auditados y pueden afectar la factura.</p>
                <dl className="divide-y divide-gray-100 rounded-2xl border border-gray-100 text-sm">
                  {filas.map(([k, v]) => <div key={k} className="flex justify-between gap-3 px-3 py-2"><dt className="text-gray-500">{k}</dt><dd className="font-bold text-gray-900 text-right">{v}</dd></div>)}
                </dl>
                <p className="text-sm font-black text-rose-700">¿Estás segura de que todo está correcto y ya hiciste los últimos cambios?</p>
                <div className="grid grid-cols-2 gap-3">
                  <button type="button" onClick={() => setVerificar(false)} className="py-3 rounded-2xl border-2 border-gray-200 font-black text-gray-600">Volver a revisar</button>
                  <button type="button" onClick={() => void handleSubmit(undefined, true)} className="py-3 rounded-2xl bg-rose-600 text-white font-black">Sí, guardar</button>
                </div>
              </div>
            </div>;
          })()}
        </form>
        {/* Modal de Conflicto de Disponibilidad */}
        {showConflictModal && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-in fade-in duration-200">
            <div className="bg-white rounded-3xl shadow-2xl max-w-md w-full overflow-hidden animate-in zoom-in-95 duration-200">
              <div className="bg-rose-600 p-6 text-center text-white">
                <div className="bg-white/20 w-16 h-16 rounded-full flex items-center justify-center mx-auto mb-4 border border-white/30">
                  <AlertTriangle className="w-8 h-8 text-white" />
                </div>
                <h3 className="text-xl font-black uppercase tracking-tight">🚫 Vestido No Disponible</h3>
              </div>
              <div className="p-8 text-center space-y-4">
                <p className="text-gray-600 font-medium leading-relaxed">
                  El Vestido <span className="font-black text-gray-900 underline decoration-rose-500 decoration-2">{conflictDressCode}</span> está en un <span className="text-rose-600 font-bold uppercase">Bloqueo Total</span>.
                  <br /><br />
                  La diferencia entre fechas es <strong>menor a {conflictDays} días</strong>, lo cual no permite tiempo suficiente para lavandería y arreglos. No es posible solicitar autorización para este periodo.
                </p>
                <p className="text-sm border-l-4 border-rose-500 bg-rose-50 p-3 italic text-gray-500 font-semibold rounded-r-xl">
                  🚫 No Disponible (Menos de {conflictDays} días)
                </p>
                <button
                  onClick={() => setShowConflictModal(false)}
                  className="w-full bg-gray-900 hover:bg-gray-800 text-white font-bold py-4 rounded-2xl transition-all shadow-lg hover:shadow-gray-200 uppercase tracking-widest text-sm"
                >
                  Aceptar
                </button>
              </div>
            </div>
          </div>
        )}
        {/* Modal de Alistamiento (Yellow Zone) Optimized */}
        {showYellowModal && (
          <div className="fixed inset-0 bg-gray-900/60 backdrop-blur-sm z-[110] flex items-center justify-center p-6 animate-in fade-in duration-300">
            <div className="bg-white w-full max-w-lg rounded-[2.5rem] shadow-2xl overflow-hidden animate-in zoom-in-95 duration-300 border-4 border-amber-400">
              <div className="p-8 bg-amber-400 text-gray-900">
                <div className="flex items-center gap-4">
                  <div className="w-14 h-14 bg-white rounded-2xl flex items-center justify-center shadow-lg">
                    <Clock className="w-8 h-8 text-amber-500" />
                  </div>
                  <div>
                    <h2 className="text-2xl font-black uppercase tracking-tight">Alerta de Alistamiento</h2>
                    <p className="text-amber-900 text-xs font-black uppercase tracking-widest opacity-80">Zona Amarilla Logística</p>
                  </div>
                </div>
              </div>

              <div className="p-8 space-y-6">
                <div className="bg-amber-50 border-2 border-amber-200 p-6 rounded-3xl space-y-3">
                  <p className="font-bold text-gray-800 leading-relaxed text-sm">
                    El vestido <span className="text-amber-700 font-black">"{alistamientoData?.referencia || conflictDressCode}"</span> entra en el rango de <span className="text-amber-600 font-black uppercase">Permiso Especial</span> (5 a 10 días).
                    {alistamientoData?.contratoPadre && (
                      <span className="block mt-2 text-xs text-gray-500">
                        Cruce con contrato: #{alistamientoData.contratoPadre} (Evento: {alistamientoData.fechaOcupado})
                      </span>
                    )}
                  </p>
                  <div className="flex items-center gap-2 text-amber-600 font-black text-[10px] uppercase tracking-widest bg-white/50 p-2 rounded-lg border border-amber-100">
                    <Clock className="w-4 h-4" />
                    Requiere Autorización del Administrador
                  </div>
                </div>

                <p className="text-xs text-gray-400 font-medium px-2 text-center">
                  ¿Deseas solicitar una autorización especial para alquilar esta prenda en este periodo? El contrato se creará con estado <span className="font-bold underline">"Pendiente de Aprobación"</span>.
                </p>

                <div className="flex gap-4 pt-4">
                  <button
                    onClick={() => setShowYellowModal(false)}
                    className="flex-1 py-4 border-2 border-gray-100 rounded-2xl font-black text-gray-400 hover:bg-gray-50 transition-all uppercase tracking-widest text-[10px]"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={handleSolicitarAutorizacion}
                    disabled={isSubmittingException}
                    className="flex-[2] py-4 bg-gray-900 hover:bg-black text-white rounded-2xl font-black transition-all shadow-lg shadow-amber-100 disabled:opacity-50 uppercase tracking-widest text-[10px] flex items-center justify-center gap-2"
                  >
                    {isSubmittingException ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Solicitar Autorización'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
