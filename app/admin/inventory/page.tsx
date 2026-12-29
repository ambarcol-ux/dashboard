'use client';
import {todasLasFilas} from '@/lib/todas-las-filas';
import DressThumb from '@/components/DressThumb';
import { createPortal } from 'react-dom';
import { downloadCatalogPdf } from '@/lib/dress-catalog-pdf';
import { codeCandidates, miniPath } from '@/lib/dress-photos';
import { EXCEPCION_DIAS, diasParaPlazo, fichaBloquea, fichaFaltantes, plazoTexto, type FichaVestido } from '@/lib/dress-completeness';
import {usePermissions} from '@/lib/use-permissions';
import {canEditSavedRecords} from '@/lib/saved-record-editing';
import {useVerifiedAccess} from '@/components/VerifiedAccessProvider';

import React, { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { 
  Search, Package, MapPin, ArrowLeftRight, Loader2, 
  Trash2, Plus, Filter, LayoutGrid, List as ListIcon, CheckCircle2, ChevronLeft, ShieldAlert, ChevronDown,
  X, FileText, TrendingUp, Clock, DollarSign, List, RotateCcw, Archive, ArchiveRestore, QrCode, Download, ShoppingBag
} from 'lucide-react';
import {downloadDressQr,dressLabelsPdf,dressQrImage} from '@/lib/dress-qr';
import { toast, Toaster } from 'sonner';
import Link from 'next/link';
import Sidebar from '@/components/Sidebar';
import InventoryByStatus from '@/components/InventoryByStatus';
import InventoryRotation from '@/components/InventoryRotation';
import InventoryCount from '@/components/InventoryCount';
import InventoryDuplicates from '@/components/InventoryDuplicates';
import DressRemovalDialog from '@/components/DressRemovalDialog';
import {CLASSIFICATION_STYLES, UNCLASSIFIED_STYLE, type DressClassification} from '@/lib/inventory';
import DressSaleDialog from '@/components/DressSaleDialog';
import VestidoHistorial from '@/components/arreglos/VestidoHistorial';
import ArregloFotos from '@/components/arreglos/ArregloFotos';
import EstiloVestido, { estiloDe, estiloFalta, estiloVacio, type Estilo } from '@/components/EstiloVestido';
import PiezasVestido from '@/components/PiezasVestido';
import { piezasDe, type Pieza } from '@/lib/dress-pieces';

// Pesos colombianos with thousands separator in price inputs (3.500.000); only digits are saved.
const soloDigitos = (t: string) => t.replace(/\D/g, '');
const miles = (v: unknown) => { if (typeof v === 'number') return Number.isFinite(v) ? Math.round(v).toLocaleString('es-CO') : ''; const d = soloDigitos(String(v ?? '')); return d ? Number(d).toLocaleString('es-CO') : ''; };

/** Preview photo of a dress: front, else any loaded photo. */
const fotoDe = (v: Record<string, unknown>) => (v.foto_frente || v.imagen_url || v.foto_espalda || v.foto_detalle || null) as string | null;

/** ✓ Completo / ✗ Falta next to each item (owner's order, 23/12/2026): same rule as contracts (fichaFaltantes), updated as data is filled or removed.
 *  Style (used by the AI) and sale price are shown in gray as recommended, without the red mark. */
function FichaMarca({ v }: { v: FichaVestido & { silueta?: unknown; precio_venta?: unknown } }) {
  const falta = fichaFaltantes(v);
  const rec = [!v.silueta && 'estilo', v.precio_venta == null && 'precio de venta'].filter(Boolean) as string[];
  return <div className="mt-1 text-[10px] font-black normal-case leading-tight tracking-normal">
    {falta.length ? <span className="text-red-600">✗ Falta: <span className="font-bold">{falta.join(', ')}</span></span> : <span className="text-emerald-600">✓ Completo</span>}
    {rec.length > 0 && <span className="block font-medium text-gray-400">Recomendado: {rec.join(', ')}</span>}
  </div>;
}

export default function InventoryPage() {
  const readAccess = useVerifiedAccess();
  const [loading, setLoading] = useState(true);
  const [vestidos, setVestidos] = useState<any[]>([]);
  const [sedes, setSedes] = useState<any[]>([]);
  // ?q=CODE (from the Catálogo) pre-fills the search.
  const [searchTerm, setSearchTerm] = useState(() => typeof window === 'undefined' ? '' : new URLSearchParams(window.location.search).get('q') || '');
  const [updatingId, setUpdatingId] = useState<string | number | null>(null);
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('table');
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  // The 3 photos of a new dress (front, back, detail): required to save.
  const [newFotos, setNewFotos] = useState<Partial<Record<string, File>>>({});
  const [newDress, setNewDress] = useState({
    codigo: '',
    nombre: '',
    clasificacion_id: '',
    talla: '',
    color: '',
    precio: '',
    precio_venta: '',
    costo_compra: '',
    sede_actual_id: '',
    para_alquiler: true,
    para_venta: false,
    estilo: estiloVacio() as Estilo,
    piezas: null as Pieza[] | null
  });
  const [clasificaciones, setClasificaciones] = useState<DressClassification[]>([]);
  const [clasificacionFilter, setClasificacionFilter] = useState<string>(''); // '' todas, 'none' sin clasificar, o id
  const [categoriaFilter, setCategoriaFilter] = useState<string>('');
  const [catalogBusy, setCatalogBusy] = useState(false), [bulkOpen, setBulkOpen] = useState(false); // '' todas, 'none' sin categoría, o nombre
  const [showArchived, setShowArchived] = useState(false);
  const [inventoryTab, setInventoryTab] = useState<'bandeja' | 'estado' | 'rotacion' | 'duplicados' | 'toma'>(() => { const q = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null; return q?.get('tab') === 'toma' ? 'toma' : q?.get('tab') === 'rotacion' ? 'rotacion' : q?.get('vista') === 'estado' ? 'estado' : 'bandeja'; });
  const [removalTarget, setRemovalTarget] = useState<{id: string; codigo: string} | null>(null);
  const [user, setUser] = useState<any>(null);
  const userPermissions = usePermissions(user?.id ? String(user.id) : null);
  // «Editar inventario de su sede» (Roles y permisos): sedes whose dresses this user may create and edit.
  const [sedesEditables, setSedesEditables] = useState<string[]>([]);
  useEffect(() => { if (!user?.id) return; void supabase.rpc('sedes_inventario_editables').then(({ data }) => setSedesEditables(Array.isArray(data) ? data.map(String) : [])); }, [user?.id]);
  const canEditInv = sedesEditables.length > 0;
  // Sede-limited roles (e.g. store leader) only see their own sedes in this list; dresses stay visible across sedes elsewhere (availability).
  // Roles with «Todas las sedes» on «Ver Gestión de inventario» see every site, but only edit their own.
  const [verTodasSedes, setVerTodasSedes] = useState(false);
  useEffect(() => { if (!user?.id) return; void supabase.rpc('mi_permiso_todas_sedes', { p_permiso: 'panel.inventory' }).then(({ data }) => setVerTodasSedes(data === true)); }, [user?.id]);
  const misSedes = !verTodasSedes && sedesEditables.length > 0 && sedes.length > 0 && sedesEditables.length < sedes.length ? sedes.filter(s => sedesEditables.includes(String(s.id))) : null;
  /** Dresses of other sites are view only for users limited to their sites. */
  const soloVer = (id: unknown) => { const v = vestidos.find(x => String(x.id) === String(id)); if (sedesEditables.length > 0 && !canEditDress(v)) { toast.error(sinSede(v) ? `${v?.codigo || 'Este vestido'} no tiene una sede válida: asígnale tu sede en la columna Ubicación.` : `${v?.codigo || 'Este vestido'} es de otra sede: solo puedes verlo.`); return true; } return false; };
  /** A dress whose site was deleted (or never set) has no valid site; administration can fix it (assign the site and its data). */
  const sinSede = (v: { sede_actual_id?: unknown } | null | undefined) => !!v && !sedes.some(s => String(s.id) === String(v.sede_actual_id));
  const canEditDress = (v: { sede_actual_id?: unknown } | null | undefined) => !!v && (sedesEditables.includes(String(v.sede_actual_id)) || (sinSede(v) && (String(user?.rol || '').toLowerCase() === 'admin' || sedesEditables.length > 0)));
  const [sedeFilter, setSedeFilter] = useState<string>(''); // Filtro por Sede Principal ('none' = sin sede)
  const [novedadFilter, setNovedadFilter] = useState<string>('');
  // ?vista=demorados (alert «Mantenimiento demorado»): only dresses in maintenance for more than 7 days, with their days.
  const [demorados, setDemorados] = useState<{ vestido_id: string; codigo: string; dias: number }[] | null>(null);
  useEffect(() => { if (new URLSearchParams(window.location.search).get('vista') !== 'demorados') return; void supabase.rpc('vestidos_mantenimiento_demorado', { p_sede: null }).then(({ data }) => setDemorados((data || []) as { vestido_id: string; codigo: string; dias: number }[])); }, []);
  const [editState, setEditState] = useState<Record<number, any>>({}); // Estado local de edición por vestidoid
  const [profilesList, setProfilesList] = useState<any[]>([]);

  // -- Expediente de Prenda Dossier (New) --
  const [dossierOpen, setDossierOpen] = useState(false);
  const [selectedDressDossier, setSelectedDressDossier] = useState<any>(null);
  const [qrView, setQrView] = useState('');
  const [activeDossierTab, setActiveDossierTab] = useState<'alquileres' | 'mantenimiento' | 'estadisticas' | 'traslados'>('alquileres');
  const [dossierRentals, setDossierRentals] = useState<any[]>([]);
  const [dossierMaintenance, setDossierMaintenance] = useState<any[]>([]);
  const [, setDossierStats] = useState<any>(null);
  const [dossierTransfers, setDossierTransfers] = useState<any[]>([]);
  const [dossierLoading, setDossierLoading] = useState(false);

  const [editingDress, setEditingDress] = useState<EditableDress | null>(null);
  const [sellingDress, setSellingDress] = useState<{ id: number; codigo: string; nombre: string | null; precio_venta?: number | null; sede_actual_id?: string | null } | null>(null);
  // -- Modal de Traslado --
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferVestido, setTransferVestido] = useState<any>(null);
  const [transferTargetSede, setTransferTargetSede] = useState<string>('');
  const [transferForm, setTransferForm] = useState({
    motivo: '',
    realizado_por: '',
    autorizado_por: ''
  });

  // -- Reversión de Venta (Rollback) --
  const [showRollbackModal, setShowRollbackModal] = useState(false);
  const [rollbackDress, setRollbackDress] = useState<any>(null);
  const [rollbackLoading, setRollbackLoading] = useState(false);

  useEffect(() => {
    const checkUser = async () => {
      const {user, profile} = await readAccess();
      if (user) {
        setUser({ ...user, rol: profile?.rol, nombre: profile?.nombre });
      }
    };
    void checkUser().catch(() => {window.location.href='/login';});
    loadData();
  }, []);

  const handleLogout = async () => {
    await supabase.auth.signOut();
    window.location.href = '/login';
  };

  const handleAddDress = async () => {
    const faltan = dressMissing(newDress, newFotos);
    if (faltan.length) {
       toast.error(`Para guardar, corrige: ${faltan.join(' ')}`);
       return;
    }
    setSaving(true);
    try {
      // 0. El código es único en todo el inventario (todas las sedes, también archivados).
      const { data: duplicate } = await supabase
        .from('vestidos')
        .select('id')
        .ilike('codigo', newDress.codigo)
        .limit(1)
        .maybeSingle();

      if (duplicate) {
        toast.error(`El código ${newDress.codigo} ya existe en el inventario. Cambia el código (por ejemplo agrega una letra al final).`);
        return;
      }

      // 1. Mapeo Quirúrgico: Solo enviamos lo que el usuario confirmó
      const insertData = {
        codigo: newDress.codigo,
        nombre: newDress.nombre.trim(),
        talla: newDress.talla.trim().toUpperCase(),
        color: newDress.color.trim().toUpperCase(),
        precio_sugerido: newDress.precio ? Number(newDress.precio) : null,
        precio_venta: newDress.precio_venta ? Number(newDress.precio_venta) : null,
        costo_compra: newDress.costo_compra ? Number(newDress.costo_compra) : null,
        silueta: newDress.estilo.silueta, corpino: newDress.estilo.corpino, escote: newDress.estilo.escote, mangas: newDress.estilo.mangas, detalles: newDress.estilo.detalles, tela: newDress.estilo.tela || null,
        para_alquiler: newDress.para_alquiler,
        para_venta: newDress.para_venta,
        piezas: newDress.piezas,
        clasificacion_id: Number(newDress.clasificacion_id),
        sede_principal_id: newDress.sede_actual_id,
        sede_actual_id: newDress.sede_actual_id,
        estado: 'Disponible'
      };
      
      // Photos are prepared first, so a photo that cannot be read stops the save before anything is created.
      const blobs: [string, Blob][] = [];
      for (const [slot, label] of PHOTO_SLOTS) {
        try { blobs.push([slot, await resizePhoto(newFotos[slot] as File)]); }
        catch (e) { toast.error(`Foto ${label}: ${e instanceof Error ? e.message : 'no se pudo leer.'} Cámbiala y vuelve a guardar.`); return; }
      }
      const { data: creado, error } = await supabase
        .from('vestidos')
        .insert([insertData]).select('id').single();
      if (error) { toast.error(dressSaveError(error, newDress.codigo)); return; }
      const patch: Record<string, string> = {}, fallas: string[] = [];
      for (const [slot, blob] of blobs) {
        const path = `${creado.id}/${slot}-${Date.now()}.jpg`;
        const { error: up } = await supabase.storage.from('vestidos_fotos').upload(path, blob, { contentType: 'image/jpeg' });
        if (up) { fallas.push(PHOTO_SLOTS.find(([k]) => k === slot)?.[1] || slot); continue; }
        await uploadMini(path, blob);
        patch[slot] = supabase.storage.from('vestidos_fotos').getPublicUrl(path).data.publicUrl;
      }
      if (patch.foto_frente) patch.imagen_url = patch.foto_frente;
      if (Object.keys(patch).length) await supabase.from('vestidos').update(patch).eq('id', creado.id);
      if (fallas.length) toast.error(`El vestido quedó creado, pero no se pudo subir la foto ${fallas.join(', ')}. Ábrelo y súbela desde su ficha.`, { duration: 10000 });
      else toast.success('Vestido registrado correctamente con sus 3 fotos 💎');
      setNewFotos({});
      
      setIsModalOpen(false);
      setNewDress({ 
        codigo: '', 
        nombre: '', 
        clasificacion_id: '', 
        talla: '', 
        color: '', 
        precio: '', 
        precio_venta: '', 
        costo_compra: '',
        sede_actual_id: '',
        para_alquiler: true,
        para_venta: false,
        estilo: estiloVacio(),
        piezas: null
      });
      loadData();
    } catch (err: any) {
      console.error('Error detallado de DB:', err.message, err.details, err.hint);
      toast.error(dressSaveError(err, newDress.codigo));
    } finally {
      setSaving(false);
    }
  };

  // Sale: registered with its invoice data and cash income (only dresses marked «Venta»).
  const handleVenderVestido = (v: any) => {
    if (soloVer(v.id)) return;
    if (!v?.para_venta) { toast.error(`El vestido ${v.codigo} no está marcado para venta. Edítalo, marca «Venta» y escribe su precio de venta.`); return; }
    setSellingDress(v);
  };

  const handleDeBajaVestido = async (id: number, codigo: string) => {
    if (soloVer(id)) return;
    if (!confirm(`¿Dar de BAJA el vestido ${codigo} por DAÑO? Para venderlo usa «Vender vestido».`)) return;
    const nuevoEstado = 'Dañado/Baja';
    
    setUpdatingId(id);
    try {
      const { error } = await supabase
        .from('vestidos')
        .update({ estado: nuevoEstado })
        .eq('id', id);
      
      if (error) throw error;
      toast.success(`Vestido marcado como ${nuevoEstado} 💎`);
      loadData();
    } catch (err: any) {
      console.error(err);
      toast.error('Error al dar de baja: ' + err.message);
    } finally {
      setUpdatingId(null);
    }
  };

  const loadData = async () => {
    setLoading(true);
    let sData: any[] = [];
    let vData: any[] = [];

    // 1. FETCH SEDES (ULTRA SIMPLE - MINUSCULAS)
    try {
      const { data, error } = await supabase
        .from('sedes')
        .select('id, nombre');
      
      if (error) {
        console.error('Error Sedes detallado:', JSON.stringify(error, null, 2));
      } else {
        sData = data || [];
        console.log('Sedes cargadas OK:', sData);
      }
    } catch (err) {
      console.error('Crash Sedes:', JSON.stringify(err, null, 2));
    }

    // 2. FETCH VESTIDOS
    try {
      const { data, error } = await todasLasFilas(() => supabase
        .from('vestidos')
        .select('id, codigo, nombre, talla, color, sede_principal_id, sede_actual_id, estado, precio_sugerido, precio_venta, costo_compra, para_alquiler, para_venta, stock_total, clasificacion_id, categoria, archivado, archivado_at, motivo_archivo, qr_token, imagen_url, foto_frente, foto_espalda, foto_detalle, piezas, silueta, corpino, escote, mangas, detalles, tela')
        .order('codigo', { ascending: true }).order('id'));
      
      if (error) {
        console.error('Error Vestidos detallado:', JSON.stringify(error, null, 2));
      } else {
        vData = data || [];
      }
    } catch (err) {
      console.error('Crash Vestidos:', JSON.stringify(err, null, 2));
    }

    // 2.2 FETCH CLASIFICACIONES
    try {
      const { data, error } = await supabase
        .from('clasificaciones_vestido')
        .select('id, nombre, orden, activo')
        .order('orden');
      if (error) throw error;
      setClasificaciones(data || []);
    } catch (err) {
      console.error('Error cargando clasificaciones:', err);
    }

    // 2.5 FETCH PROFILES FOR TRANSFERS
    try {
      const { data: profilesData } = await supabase.from('profiles').select('id, nombre, rol, email').order('nombre');
      if (profilesData) setProfilesList(profilesData);
    } catch (err) {
      console.error('Error cargando perfiles:', err);
    }

    // 3. MAPPING & STATE
    const mapped = vData.map(v => ({
      ...v,
      sede: sData.find(s => s.id === v.sede_actual_id) || null
    }));

    setSedes(sData);
    setVestidos(mapped);
    setLoading(false);
  };

  const handleEditChange = (id: number, field: string, value: any) => {
    if (soloVer(id)) return;
    setEditState(prev => ({
      ...prev,
      [id]: { 
        ...(prev[id] || {}), 
        [field]: field === 'precio_venta' || field === 'costo_compra' ? (value === '' ? null : Number(value)) : field === 'precio_sugerido' || field === 'stock_total' ? Number(value) : value 
      }
    }));
  };

  const handleSaveVestido = async (id: number) => {
    if (soloVer(id)) return;
    const changes = editState[id];
    if (!changes) return;

    setUpdatingId(id);
    try {
      const { error } = await supabase
        .from('vestidos')
        .update(changes)
        .eq('id', id);
      
      if (error) throw error;
      toast.success('Cambios guardados con éxito 💎');
      
      // Limpiar estado de edición para esta fila y recargar
      setEditState(prev => {
        const newState = { ...prev };
        delete newState[id];
        return newState;
      });
      loadData();
    } catch (err: any) {
      console.error(err);
      toast.error('Error al guardar: ' + err.message);
    } finally {
      setUpdatingId(null);
    }
  };

  // A dress whose sede no longer exists gets its sede assigned directly (state unchanged, logged); otherwise it is a transfer.
  const changeSede = async (v: { id: number; codigo: string; sede_actual_id: string | null }, newSedeId: string) => {
    if (soloVer(v.id)) return;
    if (!newSedeId || sedes.some(s => s.id === v.sede_actual_id)) return handleTransfer(v, newSedeId);
    if (misSedes && !misSedes.some(s => s.id === newSedeId)) { toast.error('Solo puedes asignarle tu propia sede. Si el vestido es de otra sede, avísale a esa sede.'); return; }
    setUpdatingId(v.id);
    try {
      const { error } = await supabase.from('vestidos').update({ sede_actual_id: newSedeId, sede_principal_id: newSedeId }).eq('id', v.id);
      if (error?.code === '23505') {
        // Same code (or same name) already in that store: say which dress it is and what to do, so the store solves it alone.
        const sede = sedes.find(s => s.id === newSedeId)?.nombre || 'esa sede';
        if (String(error.message).includes('unique_vestido_sede')) {
          const { data: yo } = await supabase.from('vestidos').select('nombre').eq('id', v.id).maybeSingle();
          const { data: otro } = await supabase.from('vestidos').select('codigo,estado,archivado').eq('sede_principal_id', newSedeId).eq('nombre', yo?.nombre || '').limit(1).maybeSingle();
          toast.error(`En ${sede} ya hay un vestido con el mismo nombre «${String(yo?.nombre || '').trim()}»${otro ? ` (código ${otro.codigo}, ${otro.estado}${otro.archivado ? ', archivado' : ''})` : ''}. Si es el mismo vestido, este es un duplicado: archívalo. Si es otro, cámbiale el nombre en su ficha (Editar, por ejemplo con la talla) y vuelve a asignar la sede.`, { duration: 15000 });
          return;
        }
        const { data: otro } = await supabase.from('vestidos').select('nombre,estado,archivado').eq('sede_actual_id', newSedeId).ilike('codigo', v.codigo.trim()).limit(1).maybeSingle();
        toast.error(`En ${sede} ya existe el código ${v.codigo.trim()}${otro ? ` («${String(otro.nombre || '').trim()}», ${otro.estado}${otro.archivado ? ', archivado' : ''})` : ''}. Si es el mismo vestido, este es un duplicado: déjalo archivado. Si es otro vestido, cámbiale el código en su ficha (Editar) y vuelve a asignar la sede.`, { duration: 15000 });
        return;
      }
      if (error) throw error;
      await supabase.from('bitacora_vestidos').insert({ vestido_id: v.id, usuario_email: user?.email || user?.nombre || null, accion: 'Sede asignada', motivo: 'Vestido sin sede asignada', detalle: `Sede: ${sedes.find(s => s.id === newSedeId)?.nombre || newSedeId}` });
      toast.success(`Sede asignada a ${v.codigo}. El estado no cambió.`);
      loadData();
    } catch (err) {
      toast.error('No se pudo asignar la sede: ' + (err instanceof Error ? err.message : (err as { message?: string })?.message || 'Error desconocido'));
    } finally {
      setUpdatingId(null);
    }
  };

  // Moving a dress to another store always goes through a request in Traslados (loan with return date or definitive, approved by its store).
  const handleTransfer = (v: any, newSedeId: string) => {
    if (!newSedeId || newSedeId === v.sede_actual_id) return;
    window.location.assign(`/dashboard/traslados?vestido=${v.id}&destino=${newSedeId}`);
  };

  const confirmTransfer = async () => {
    if (!transferVestido || !transferTargetSede) return;
    if (!transferForm.motivo || !transferForm.realizado_por || !transferForm.autorizado_por) {
      toast.error('Todos los campos del traslado son obligatorios');
      return;
    }
    
    setUpdatingId(transferVestido.id);
    setShowTransferModal(false);
    
    try {
      // 1. Insertar en traslados_bitacora
      const { error: bitacoraError } = await supabase
        .from('traslados_bitacora')
        .insert({
          vestido_id: transferVestido.id,
          sede_origen_id: transferVestido.sede_actual_id,
          sede_destino_id: transferTargetSede,
          motivo: transferForm.motivo,
          realizado_por: transferForm.realizado_por,
          autorizado_por: transferForm.autorizado_por
        });
      
      if (bitacoraError) throw bitacoraError;

      // 2. Actualizar vestido (sede_principal y sede_actual)
      const { error: dressError } = await supabase
        .from('vestidos')
        .update({ 
          sede_principal_id: transferTargetSede,
          sede_actual_id: transferTargetSede,
          estado: 'Disponible' // Al trasladar vuelve a estar disponible en sede
        })
        .eq('id', transferVestido.id);
      
      if (dressError) throw dressError;

      toast.success('Traslado registrado en historial y completado con éxito 💎');
      loadData();
    } catch (err: any) {
      console.error(err);
      toast.error('Error al procesar traslado: ' + err.message);
    } finally {
      setUpdatingId(null);
      setTransferVestido(null);
      setTransferTargetSede('');
    }
  };

  const handleDeleteVestido = (id: string, codigo: string) => { if (!soloVer(id)) setRemovalTarget({ id, codigo }); };

  const handleRestoreVestido = async (id: string, codigo: string) => {
    if (soloVer(id)) return;
    setUpdatingId(id);
    const { error } = await supabase.rpc('restaurar_vestido', { p_id: id });
    setUpdatingId(null);
    if (error) { toast.error(error.message); return; }
    toast.success(`Código ${codigo} restaurado en la bandeja`);
    loadData();
  };

  const handleClasificacion = async (id: string, value: string) => {
    setUpdatingId(id);
    const { data, error } = await supabase
      .from('vestidos')
      .update({ clasificacion_id: value ? Number(value) : null })
      .eq('id', id)
      .select('id');
    setUpdatingId(null);
    if (error) { toast.error('No se pudo guardar la clasificación: ' + error.message); return; }
    if (!data?.length) { toast.error('No tienes permiso sobre códigos de esta sede.'); return; }
    const { data: cat } = await supabase.from('vestidos').select('categoria').eq('id', id).maybeSingle();
    setVestidos(prev => prev.map(v => v.id === id ? { ...v, clasificacion_id: value ? Number(value) : null, categoria: cat?.categoria ?? null } : v));
  };

  const clasificacionNombre = (id: number | null | undefined) => clasificaciones.find(c => c.id === id)?.nombre;

  const confirmRollback = async () => {
    if (!rollbackDress) return;
    if (soloVer(rollbackDress.id)) return;
    setRollbackLoading(true);
    try {
      const { error } = await supabase
        .from('vestidos')
        .update({ estado: 'Disponible' })
        .eq('codigo', rollbackDress.codigo);
      
      if (error) throw error;
      
      toast.success(`Venta del vestido ${rollbackDress.codigo} revertida con éxito 💎`);
      setShowRollbackModal(false);
      setRollbackDress(null);
      loadData();
    } catch (err: any) {
      console.error('Error al revertir venta:', err);
      toast.error('Error al revertir venta: ' + (err.message || 'Error desconocido'));
    } finally {
      setRollbackLoading(false);
    }
  };

  // -- EXPEDIENTE DE PRENDA: LOGIC --
  const openDossier = async (dress: any) => {
    setSelectedDressDossier(dress);
    setDossierOpen(true);
    setDossierLoading(true);
    setActiveDossierTab('alquileres');

    try {
      // Parallel Fetching for Dossier Tabs
      const [rentalsRes, maintenanceRes, statsRes, trasladosRes] = await Promise.all([
        // 1. Alquileres (History of Contracts)
        supabase
          .from('contrato_items_vestidos')
          .select('contrato_id, contratos(numero_contrato, cliente_nombre, fecha_evento, fecha_entrega_envio, estado)')
          .eq('vestido_id', dress.id)
          .order('created_at', { ascending: false }),

        // 2. Mantenimiento (History of repairs)
        supabase
          .from('mantenimiento_bitacora')
          .select('*')
          .eq('vestido_id', dress.id)
          .order('created_at', { ascending: false }),

        // 3. Estadísticas (Performance)
        supabase
          .from('kpi_vestidos_populares')
          .select('*')
          .eq('codigo', dress.codigo)
          .maybeSingle(),

        // 4. Traslados (History of locations)
        supabase
          .from('traslados_bitacora')
          .select('*')
          .eq('vestido_id', dress.id)
          .order('created_at', { ascending: false })
      ]);

      if (rentalsRes.error) throw new Error(`Alquileres: ${rentalsRes.error.message}`);
      if (maintenanceRes.error) throw new Error(`Mantenimiento: ${maintenanceRes.error.message}`);
      if (statsRes.error && statsRes.error.code !== 'PGRST116') throw new Error(`Estadísticas: ${statsRes.error.message}`);
      if (trasladosRes.error) throw new Error(`Traslados: ${trasladosRes.error.message}`);

      setDossierRentals(rentalsRes.data || []);
      setDossierMaintenance(maintenanceRes.data || []);
      setDossierStats(statsRes.data || null);
      setDossierTransfers(trasladosRes.data || []);

    } catch (err: any) {
      console.error('Error fetching dossier:', err);
      toast.error('No se pudo cargar la hoja de vida completa. Detalles: ' + (err.message || 'Error desconocido'));
    } finally {
      setDossierLoading(false);
    }
  };

  const sedeExiste = (id: string | null | undefined) => !!id && sedes.some(s => s.id === id);
  // Data issues to clean before invoicing (Siigo).
  const novedadesDe = (v: {clasificacion_id?: unknown; codigo?: unknown; sede_actual_id?: string | null; talla?: unknown; color?: unknown; nombre?: unknown; precio_sugerido?: unknown; precio_venta?: unknown; imagen_url?: unknown; foto_frente?: unknown; foto_espalda?: unknown; foto_detalle?: unknown}) => {
    const n: string[] = [];
    if (!v.clasificacion_id) n.push('Sin clasificación');
    if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(String(v.codigo || ''))) n.push('Código inválido');
    if (!sedeExiste(v.sede_actual_id)) n.push('Sin sede');
    if (!String(v.talla || '').trim()) n.push('Sin talla');
    if (!String(v.color || '').trim()) n.push('Sin color');
    if (!(v as {silueta?: unknown}).silueta) n.push('Sin estilo');
    if ((v as {piezas?: unknown}).piezas == null) n.push('Sin piezas revisadas');
    if (!String(v.nombre || '').trim()) n.push('Sin nombre');
    if (!(Number(v.precio_sugerido) > 0)) n.push('Sin precio de alquiler');
    if (v.precio_venta == null) n.push('Sin precio de venta');
    if (!String(v.imagen_url || v.foto_frente || '').trim()) n.push('Sin fotos');
    else if (!v.foto_frente || !v.foto_espalda || !v.foto_detalle) n.push('Faltan fotos');
    return n;
  };
  const filtered = vestidos.filter(v => {
    const searchMatch = 
      (v.codigo || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (clasificacionNombre(v.clasificacion_id) || '').toLowerCase().includes(searchTerm.toLowerCase()) ||
      (v.nombre && v.nombre.toLowerCase().includes(searchTerm.toLowerCase()));
    
    const sedeMatch = (!misSedes || misSedes.some(s => s.id === v.sede_actual_id) || !sedeExiste(v.sede_actual_id)) && (sedeFilter === '' || (sedeFilter === 'none' ? !sedeExiste(v.sede_actual_id) : v.sede_actual_id === sedeFilter));
    const novedadMatch = novedadFilter === '' || (novedadFilter === 'any' ? novedadesDe(v).length > 0 : novedadFilter === 'ficha' ? fichaFaltantes(v).length > 0 : novedadesDe(v).includes(novedadFilter));
    const clasificacionMatch = (clasificacionFilter === '' ||
      (clasificacionFilter === 'none' ? !v.clasificacion_id : String(v.clasificacion_id) === clasificacionFilter))
      && (categoriaFilter === '' || (categoriaFilter === 'none' ? !v.categoria : v.categoria === categoriaFilter));
    
    const demoradoMatch = !demorados || demorados.some(x => String(x.vestido_id) === String(v.id));
    return searchMatch && sedeMatch && clasificacionMatch && novedadMatch && demoradoMatch && Boolean(v.archivado) === showArchived;
  });

  if (loading && vestidos.length === 0) {
    return (
      <div className="min-h-screen bg-gray-50 flex items-center justify-center">
        <Loader2 className="w-10 h-10 animate-spin text-rose-500" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#f8fafc] flex">
      <Toaster position="top-right" richColors />
      
      <Sidebar user={user} handleLogout={handleLogout} activePage="inventory" />

      <main translate="no" className="flex-1 p-4 md:p-8 overflow-y-auto">
        <div className="max-w-7xl mx-auto space-y-8 animate-in fade-in duration-500">
        
        {/* Header */}
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <Link 
              href="/dashboard" 
              className="p-3 bg-white text-gray-400 hover:text-rose-500 rounded-2xl border border-gray-100 shadow-sm transition-all active:scale-95 group"
            >
              <ChevronLeft className="w-6 h-6 group-hover:-translate-x-1 transition-transform" />
            </Link>
            <div>
              <h1 className="text-3xl font-black text-gray-900 flex items-center gap-3 tracking-tight">
                <Package className="w-8 h-8 text-rose-500" /> LOGÍSTICA DE VESTIDOS
              </h1>
              <p className="text-gray-500 font-bold text-sm mt-1 uppercase tracking-widest">Inventory & Transfer Control</p>
            </div>
          </div>
          
          <div className="flex items-center gap-3">
             <Link href="/dashboard" className="p-3 bg-white text-gray-400 hover:text-gray-600 rounded-2xl border border-gray-100 shadow-sm transition-all active:scale-95">
               <ArrowLeftRight className="w-5 h-5 rotate-90" />
             </Link>
             <div className="flex items-center gap-2 bg-white p-1 rounded-2xl shadow-sm border border-gray-100">
              <button 
                onClick={() => setViewMode('table')}
                className={`p-2 rounded-xl transition-all ${viewMode === 'table' ? 'bg-rose-500 text-white shadow-lg shadow-rose-100' : 'text-gray-400 hover:bg-gray-50'}`}
              >
                <ListIcon className="w-5 h-5" />
              </button>
              <button 
                onClick={() => setViewMode('grid')}
                className={`p-2 rounded-xl transition-all ${viewMode === 'grid' ? 'bg-rose-500 text-white shadow-lg shadow-rose-100' : 'text-gray-400 hover:bg-gray-50'}`}
              >
                <LayoutGrid className="w-5 h-5" />
              </button>
            </div>
          </div>
        </div>

        {/* Vista: bandeja o por estado */}
        <div className="flex items-center gap-1 bg-white p-1 rounded-2xl shadow-sm border border-gray-100 w-fit">
          {([['bandeja', 'Por sede'], ['estado', 'Por estado'], ['rotacion', 'Rotación'], ['toma', 'Toma física'], ['duplicados', 'Duplicados']] as const).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setInventoryTab(id)}
              className={`px-5 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest transition-all ${inventoryTab === id ? 'bg-rose-500 text-white shadow-lg shadow-rose-100' : 'text-gray-400 hover:bg-gray-50'}`}
            >
              {label}
            </button>
          ))}
        </div>

        {inventoryTab === 'duplicados' ? (
          <InventoryDuplicates />
        ) : inventoryTab === 'toma' ? (
          <InventoryCount sedes={(misSedes || sedes).map(x => ({ id: String(x.id), nombre: String(x.nombre) }))} />
        ) : inventoryTab === 'rotacion' ? (
          <InventoryRotation />
        ) : inventoryTab === 'estado' ? (
          <InventoryByStatus vestidos={vestidos.filter(v => !v.archivado)} sedes={sedes} clasificaciones={clasificaciones} />
        ) : (<>
        {demorados && <div className="bg-blue-50 border border-blue-200 rounded-2xl p-4 text-sm text-blue-900">
          <div className="flex flex-wrap items-center justify-between gap-2"><b>Mantenimiento demorado: {demorados.length} vestido{demorados.length === 1 ? '' : 's'} en lavandería o arreglo hace más de 7 días.</b>
            <button type="button" className="underline font-bold" onClick={() => { setDemorados(null); window.history.replaceState(null, '', '/admin/inventory'); }}>Ver todo el inventario</button></div>
          <div className="flex flex-wrap gap-2 mt-2">{demorados.map(x => { const v = vestidos.find(d => String(d.id) === String(x.vestido_id)); return <button type="button" key={x.vestido_id} disabled={!v} onClick={() => v && openDossier(v)} title="Abrir la ficha para registrar el regreso" className="px-2 py-1 rounded-lg bg-white border border-blue-200 font-bold hover:bg-blue-100">{x.codigo} · {x.dias} días</button>; })}</div>
        </div>}
        {(() => { // Records that cannot be contracted from the deadline on, per branch.
          const visibles = new Set((misSedes || sedes).map(x => String(x.id)));
          const porSede = new Map<string, number>();
          for (const v of vestidos) if (!v.archivado && (!misSedes || visibles.has(String(v.sede_actual_id))) && fichaFaltantes(v).length) { const k = sedes.find(x => x.id === v.sede_actual_id)?.nombre || 'Sin sede'; porSede.set(k, (porSede.get(k) || 0) + 1); }
          const total = [...porSede.values()].reduce((a, b) => a + b, 0);
          if (!total) return null;
          return <div className={`${fichaBloquea() ? 'bg-red-50 border-red-200 text-red-900' : 'bg-amber-50 border-amber-200 text-amber-900'} border rounded-2xl p-4 text-sm`}>
            <b>{total} vestido{total === 1 ? '' : 's'} o accesorio{total === 1 ? '' : 's'} con ficha incompleta (fotos de frente, espalda y detalle, talla, color, clasificación o precio de alquiler). </b>
            {fichaBloquea() ? 'Ya no se pueden incluir en contratos nuevos hasta completarlos.' : `Desde el ${plazoTexto()} (faltan ${diasParaPlazo()} días) no se podrán incluir en contratos nuevos.`}
            <div className="flex flex-wrap gap-2 mt-2">{[...porSede.entries()].sort((a, b) => b[1] - a[1]).map(([k, n]) => <button type="button" key={k} title="Ver los vestidos por completar" onClick={() => { const id = sedes.find(x => x.nombre === k)?.id; if (!misSedes) setSedeFilter(id ? String(id) : 'none'); else if (id) setSedeFilter(String(id)); setNovedadFilter('ficha'); setDemorados(null); document.getElementById('inventario-lista')?.scrollIntoView({ behavior: 'smooth' }); }} className="px-2 py-1 rounded-lg bg-white border font-bold hover:bg-gray-100">{k}: {n} ›</button>)}</div>
            <p className="mt-1 text-xs">Toca una sede para ver solo sus vestidos por completar; en cada uno dice qué le falta.</p>
          </div>;
        })()}
        {/* Filters & Actions */}
        <div id="inventario-lista" className="scroll-mt-24 bg-white p-4 rounded-[2rem] shadow-sm border border-gray-100 flex flex-col gap-4">
          <div className="relative w-full">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400 w-5 h-5" />
            <input 
              type="text" 
              placeholder="Buscar por código, nombre o clasificación..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              className="w-full pl-12 pr-4 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 transition-all"
            />
          </div>
          <div className="flex flex-col md:flex-row md:flex-wrap md:items-center gap-3">

          <div className="w-full md:w-auto">
            <select 
              className="w-full md:w-auto md:min-w-[14rem] px-4 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none transition-all"
              value={misSedes?.length === 1 ? misSedes[0].id : sedeFilter}
              onChange={(e) => setSedeFilter(e.target.value)}
            >
              {misSedes ? <>
                {misSedes.length > 1 && <option value="">🏠 Mis sedes</option>}
                {misSedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
              </> : <>
                <option value="">🏠 Todas las Sedes</option>
                {sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                <option value="none">Sin sede</option>
              </>}
            </select>
          </div>
          {canEditInv && <div className="w-full md:w-auto">
            <select
              className="w-full md:w-auto md:min-w-[14rem] px-4 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none transition-all"
              value={novedadFilter}
              onChange={(e) => setNovedadFilter(e.target.value)}
              aria-label="Novedades"
            >
              <option value="">⚠️ Novedades: todas</option>
              <option value="any">Con alguna novedad</option>
              <option value="ficha">Ficha incompleta (no se puede contratar)</option>
              {['Sin clasificación','Código inválido','Sin sede','Sin talla','Sin color','Sin estilo','Sin piezas revisadas','Sin nombre','Sin precio de alquiler','Sin precio de venta','Sin fotos','Faltan fotos'].map(n => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>}
          <div className="w-full md:w-auto">
            <select 
              className="w-full md:w-auto md:min-w-[14rem] px-4 py-4 bg-gray-50 border-none rounded-2xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none transition-all"
              value={clasificacionFilter}
              onChange={(e) => setClasificacionFilter(e.target.value)}
            >
              <option value="">👗 Todas las clasificaciones</option>
              {clasificaciones.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              <option value="none">Sin clasificar</option>
            </select>
            <select
              value={categoriaFilter}
              onChange={(e) => setCategoriaFilter(e.target.value)}
              aria-label="Categoría"
              className="px-4 py-3 bg-white border border-gray-200 rounded-xl text-sm font-bold text-gray-700 shadow-sm"
            >
              <option value="">🏷️ Todas las categorías</option>
              {Array.from(new Set(vestidos.filter(v => clasificacionFilter === '' || String(v.clasificacion_id) === clasificacionFilter).map(v => v.categoria).filter(Boolean))).sort().map(c => <option key={c} value={c}>{c}</option>)}
              <option value="none">Sin categoría</option>
            </select>
          </div>
          <button
            onClick={() => setShowArchived(a => !a)}
            className={`w-full md:w-auto px-5 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest border transition-all flex items-center justify-center gap-2 whitespace-nowrap ${showArchived ? 'bg-gray-900 text-white border-gray-900' : 'bg-gray-50 text-gray-500 border-gray-100 hover:bg-gray-100'}`}
            title="Ver los códigos archivados para restaurarlos"
          >
            <Archive className="w-4 h-4" /> Archivados
          </button>
          <button
            onClick={() => { const t = toast.loading('Generando etiquetas…'); dressLabelsPdf(filtered).then(() => toast.success('Etiquetas listas', { id: t })).catch(e => toast.error(e.message, { id: t })); }}
            className="w-full md:w-auto px-5 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest border transition-all flex items-center justify-center gap-2 whitespace-nowrap bg-gray-50 text-gray-500 border-gray-100 hover:bg-gray-100"
            title="PDF con el QR de los vestidos de la lista"
          >
            <QrCode className="w-4 h-4" /> Etiquetas QR
          </button>
          {canEditInv && <button
            onClick={() => {
              // No xlsx library in the project: CSV UTF-8 with BOM opens directly in Excel.
              const cell = (x: unknown) => { const t = String(x ?? ''); return /[";\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
              const head = ['Código','Nombre','Clasificación','Categoría','Talla','Color','Precio alquiler','Precio venta','Sede actual','Estado','Novedades'];
              const rows = filtered.map(v => [v.codigo, v.nombre, clasificacionNombre(v.clasificacion_id) || '', v.categoria || '', v.talla, v.color, v.precio_sugerido ?? '', v.precio_venta ?? '', sedes.find(s => s.id === v.sede_actual_id)?.nombre || 'Sin sede', v.estado, novedadesDe(v).join(' · ')]);
              const blob = new Blob(['\uFEFF' + [head, ...rows].map(r => r.map(cell).join(';')).join('\n')], { type: 'text/csv;charset=utf-8' });
              const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `inventario-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
            }}
            className="w-full md:w-auto px-5 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest border transition-all flex items-center justify-center gap-2 whitespace-nowrap bg-gray-50 text-gray-500 border-gray-100 hover:bg-gray-100"
            title="Descargar la lista filtrada para Excel"
          >
            <Download className="w-4 h-4" /> Exportar
          </button>}
          <button
            disabled={catalogBusy || !filtered.length}
            onClick={() => {
              setCatalogBusy(true);
              const tipo = clasificacionFilter && clasificacionFilter !== 'none' ? clasificacionNombre(Number(clasificacionFilter)) : '';
              const sub = [tipo || 'Todos los tipos', categoriaFilter && categoriaFilter !== 'none' ? categoriaFilter : 'todas las categorías'].join(' · ');
              void downloadCatalogPdf(filtered.map(v => ({ codigo: String(v.codigo).trim(), nombre: v.nombre, tipo: clasificacionNombre(v.clasificacion_id) || 'Sin tipo', categoria: v.categoria || null, talla: v.talla, color: v.color, precio: Number(v.precio_sugerido) || null, foto: v.foto_frente || v.imagen_url || null })), sub)
                .catch(() => toast.error('No se pudo generar el catálogo.')).finally(() => setCatalogBusy(false));
            }}
            className="w-full md:w-auto px-5 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest border transition-all flex items-center justify-center gap-2 whitespace-nowrap bg-rose-50 text-rose-600 border-rose-100 hover:bg-rose-100 disabled:opacity-50"
            title="Catálogo en PDF con fotos de la lista filtrada (por tipo y categoría)"
          >
            <Download className="w-4 h-4" /> {catalogBusy ? 'Generando…' : 'Catálogo PDF'}
          </button>
          {canEditInv && <button type="button" onClick={() => setBulkOpen(true)}
            className="w-full md:w-auto px-5 py-4 rounded-2xl font-black text-[10px] uppercase tracking-widest border transition-all flex items-center justify-center gap-2 whitespace-nowrap bg-gray-50 text-gray-600 border-gray-200 hover:bg-gray-100"
            title="Sube muchas fotos: la referencia al inicio del nombre del archivo indica el vestido">
            <Plus className="w-4 h-4" /> Carga masiva de fotos
          </button>}
          <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
             <div className="px-6 py-4 bg-gray-50 rounded-2xl text-gray-400 font-black text-[10px] uppercase tracking-widest border border-gray-100 italic whitespace-nowrap">
               {showArchived ? 'ARCHIVADOS' : 'TOTAL STOCK'}: {filtered.length}
             </div>
             {canEditInv && <button
               onClick={() => {
                 loadData(); // Force database read
                 setIsModalOpen(true);
               }}
               className="flex-1 md:flex-none px-8 py-4 bg-rose-500 hover:bg-rose-600 text-white rounded-2xl font-black text-xs uppercase tracking-widest shadow-lg shadow-rose-100 transition-all active:scale-95 flex items-center justify-center gap-2"
             >
               <Plus className="w-4 h-4" /> Nuevo Vestido
             </button>}
          </div>
          </div>
        </div>

        {bulkOpen && <BulkPhotos vestidos={vestidos} sedes={sedes.filter(s => sedesEditables.includes(String(s.id)))} clasificaciones={clasificaciones} sedeInicial={sedeFilter && sedeFilter !== 'none' ? sedeFilter : ''} tipoInicial={clasificacionFilter && clasificacionFilter !== 'none' ? clasificacionFilter : ''} categoriaInicial={categoriaFilter && categoriaFilter !== 'none' ? categoriaFilter : ''} onClose={() => { setBulkOpen(false); loadData(); }} />}
        {sellingDress && <DressSaleDialog dress={sellingDress} onClose={() => setSellingDress(null)} onSaved={() => { setSellingDress(null); loadData(); }} />}
        {editingDress && <EditDressModal dress={editingDress} clasificaciones={clasificaciones} onClose={() => setEditingDress(null)} onSaved={() => { setEditingDress(null); loadData(); }} />}
        {/* Modal Nuevo Vestido */}
        {isModalOpen && (
          <div onClick={() => setIsModalOpen(false)} onKeyDown={e => { if (e.key === 'Escape') setIsModalOpen(false); }} className="fixed inset-0 z-[100] flex items-start justify-center p-4 overflow-y-auto bg-gray-900/60 backdrop-blur-sm animate-in fade-in duration-300">
            <div role="dialog" aria-modal="true" aria-label="Registrar prenda" onClick={e => e.stopPropagation()} className="bg-white w-full max-w-xl my-auto rounded-[3rem] shadow-2xl border border-gray-100 overflow-hidden animate-in zoom-in-95 duration-300">
              <div className="bg-rose-500 p-8 text-center relative">
                 <h2 className="text-2xl font-black text-white tracking-tight uppercase">Registrar Prenda V2</h2>
                 <p className="text-rose-100 text-[10px] font-bold uppercase tracking-widest mt-1">Conexión Directa con Sedes</p>
                 <button type="button" autoFocus aria-label="Cerrar sin guardar" onClick={() => setIsModalOpen(false)} className="absolute top-5 right-5 p-2 rounded-full bg-white/20 text-white hover:bg-white/30 transition-colors">
                   <X className="w-6 h-6" />
                 </button>
              </div>
              
              <div className="p-10 space-y-6">
                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">1. Código de Referencia *</label>
                    <input 
                      type="text" 
                      placeholder="Ej: BOG-2024-001"
                      className="w-full px-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none uppercase"
                      value={newDress.codigo}
                      onChange={(e) => setNewDress({...newDress, codigo: cleanDressCode(e.target.value)})}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">2. Clasificación *</label>
                    <select 
                      className={`w-full px-4 py-3 bg-gray-50 border rounded-xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none ${newDress.clasificacion_id ? 'border-gray-100' : 'border-rose-200'}`}
                      value={newDress.clasificacion_id}
                      onChange={(e) => setNewDress({...newDress, clasificacion_id: e.target.value})}
                    >
                      <option value="">Selecciona...</option>
                      {clasificaciones.filter(c => c.activo).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                    </select>
                  </div>
                </div>

                <div className="space-y-1">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">3. Nombre / Descripción *</label>
                  <input 
                    type="text" 
                    placeholder="Ej: Vestido Rosado con Pedrería"
                    className="w-full px-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none"
                    value={newDress.nombre}
                    onChange={(e) => setNewDress({...newDress, nombre: e.target.value})}
                  />
                </div>

                <div className="grid grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">4. Talla *</label>
                    <input 
                      type="text" 
                      placeholder="Ej: S, 8, M"
                      className="w-full px-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none uppercase"
                      value={newDress.talla}
                      onChange={(e) => setNewDress({...newDress, talla: e.target.value})}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">5. Color *</label>
                    <input 
                      type="text" 
                      placeholder="Ej: Rose Gold"
                      className="w-full px-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none"
                      value={newDress.color}
                      onChange={(e) => setNewDress({...newDress, color: e.target.value})}
                    />
                  </div>
                  <EstiloVestido value={newDress.estilo} onChange={estilo => setNewDress({...newDress, estilo})} input="w-full px-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none" label="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1" />
                  <PiezasVestido value={newDress.piezas} onChange={piezas => setNewDress({...newDress, piezas})} label="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1" />
                  <div className="space-y-1 col-span-full">
                    <span className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Disponible para *</span>
                    <div className="flex gap-4 px-1 py-2 text-sm font-bold text-gray-700">
                      <label className="flex items-center gap-2"><input type="checkbox" checked={newDress.para_alquiler} onChange={(e) => setNewDress({...newDress, para_alquiler: e.target.checked})} /> Alquiler</label>
                      <label className="flex items-center gap-2"><input type="checkbox" checked={newDress.para_venta} onChange={(e) => setNewDress({...newDress, para_venta: e.target.checked})} /> Venta</label>
                    </div>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">6. Precio de alquiler {newDress.para_alquiler ? '*' : '(opcional)'}</label>
                    <input 
                      type="text" inputMode="numeric" min="1" step="1000"
                      placeholder="Ej: 1500000"
                      className="w-full px-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none"
                      value={miles(newDress.precio)} onChange={(e) => setNewDress({...newDress, precio: soloDigitos(e.target.value)})}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">Precio de venta {newDress.para_venta ? '*' : 'sugerido'}</label>
                    <input 
                      type="text" inputMode="numeric"
                      placeholder={newDress.para_venta ? 'Obligatorio para vender' : 'Opcional'}
                      className="w-full px-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none"
                      value={miles(newDress.precio_venta)} onChange={(e) => setNewDress({...newDress, precio_venta: soloDigitos(e.target.value)})}
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">7. Sede Base *</label>
                    <select 
                      className="w-full px-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none"
                      value={newDress.sede_actual_id}
                      onChange={(e) => setNewDress({...newDress, sede_actual_id: e.target.value})}
                    >
                      <option value="">Selecciona...</option>
                      {sedes.filter(s => sedesEditables.includes(String(s.id))).map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                    </select>
                  </div>
                </div>

                <div className="space-y-2">
                  <label className="text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1">8. Fotos * (frente, espalda y detalle)</label>
                  <div className="grid grid-cols-3 gap-2">
                    {PHOTO_SLOTS.map(([slot, l]) => <label key={slot} className={`cursor-pointer rounded-xl border-2 border-dashed p-3 text-center text-[11px] font-bold ${newFotos[slot] ? 'border-emerald-300 bg-emerald-50 text-emerald-700' : 'border-gray-200 text-gray-500'}`}>
                      {newFotos[slot] ? `✓ ${l}` : `+ ${l}`}<br /><span className="font-normal break-all">{newFotos[slot]?.name || 'Elegir foto'}</span>
                      <input type="file" accept="image/*" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) setNewFotos(f => ({ ...f, [slot]: file })); e.target.value = ''; }} />
                    </label>)}
                  </div>
                </div>
                <FixList items={dressMissing(newDress, newFotos)} />
                <button
                  onClick={handleAddDress}
                  disabled={saving || dressMissing(newDress, newFotos).length > 0}
                  className="w-full py-5 bg-rose-500 hover:bg-rose-600 text-white rounded-2xl font-black text-sm uppercase tracking-widest shadow-xl shadow-rose-100 transition-all active:scale-95 flex items-center justify-center gap-3 disabled:opacity-50 mt-4"
                >
                  {saving ? <Loader2 className="w-5 h-5 animate-spin" /> : <CheckCircle2 className="w-5 h-5" />}
                  GUARDAR EN INVENTARIO
                </button>
                <button type="button" onClick={() => setIsModalOpen(false)} className="w-full py-3 text-gray-500 hover:text-gray-800 font-black text-xs uppercase tracking-widest">
                  Cancelar
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Content */}
        {viewMode === 'table' && (
          <div className="hidden min-[900px]:block bg-white rounded-[2.5rem] shadow-xl border border-gray-100">
            <div className="overflow-x-auto min-[1100px]:overflow-visible">
              <table className="w-full text-left">
                <thead>
                  <tr className="bg-gray-50 border-b border-gray-100">
                    <th className="sticky left-0 z-10 bg-gray-50 px-4 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Prenda</th>
                    <th className="px-3 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Clasificación · talla / color</th>
                    <th className="px-3 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Precio alquiler / venta</th>
                    <th className="px-3 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-center">Stock</th>
                    <th className="px-3 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest">Ubicación</th>
                    <th className="sticky right-0 z-10 bg-gray-50 px-3 py-4 text-[10px] font-black text-gray-400 uppercase tracking-widest text-center">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100">
                  {filtered.map((v) => (
                    <tr 
                      key={v.id} 
                      className="hover:bg-rose-50/30 transition-colors group cursor-pointer"
                      onClick={() => openDossier(v)}
                    >
                      <td className="sticky left-0 z-[1] bg-white group-hover:bg-rose-50 px-4 py-4 min-w-[13rem] max-w-[16rem]">
                        <div className="flex items-center gap-3">
                          <div className={`w-11 h-11 rounded-2xl flex items-center justify-center font-black shadow-sm shrink-0 ${
                            v.estado === 'De Baja' ? 'bg-rose-600 text-white rotate-0' :
                            v.estado === 'Traslado' ? 'bg-amber-100 text-amber-600 animate-pulse' : 
                            'bg-rose-100 text-rose-500'
                          }`}>
                            {fotoDe(v) ? <DressThumb src={fotoDe(v)!} alt="" className="w-11 h-11 rounded-2xl object-cover" /> : v.estado === 'De Baja' ? 'X' : v.codigo.substring(0, 2)}
                          </div>
                          <div className="min-w-0">
                            <div className="font-black text-gray-900 text-base tracking-tighter uppercase leading-none mb-1 break-all">{v.codigo}</div>
                            {!v.archivado && <FichaMarca v={v} />}
                            {v.archivado && <div className="mb-1 text-[10px] text-gray-500 normal-case">Archivado{v.archivado_at ? ` el ${new Date(v.archivado_at).toLocaleDateString('es-CO')}` : ''}: <b>{v.motivo_archivo || 'sin motivo'}</b></div>}
                            {canEditDress(v) && !v.archivado && <button type="button" onClick={(e) => { e.stopPropagation(); setEditingDress(v); }} className="mb-1 text-[9px] font-black uppercase tracking-widest text-rose-500 hover:underline">Editar todo</button>}
                            <input 
                              type="text"
                              value={editState[v.id]?.nombre !== undefined ? editState[v.id].nombre : (v.nombre || '')}
                              onClick={(e) => e.stopPropagation()} // Prevent dossier opening when editing
                              onChange={(e) => handleEditChange(v.id, 'nombre', e.target.value)}
                              className="text-[10px] text-gray-700 bg-gray-50 border border-transparent hover:border-gray-200 focus:bg-white focus:border-rose-300 w-full rounded-md px-1 py-0.5 font-bold uppercase tracking-wide transition-all outline-none"
                              placeholder="Sin nombre"
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-4" onClick={(e) => e.stopPropagation()}>
                        <select
                          value={v.clasificacion_id || ''}
                          disabled={updatingId === v.id}
                          onChange={(e) => handleClasificacion(v.id, e.target.value)}
                          className={`mb-2 max-w-full px-3 py-1.5 rounded-full border text-[10px] font-black uppercase tracking-wide outline-none cursor-pointer ${CLASSIFICATION_STYLES[clasificacionNombre(v.clasificacion_id) || ''] || UNCLASSIFIED_STYLE}`}
                          title="Cambiar clasificación"
                        >
                          <option value="">Sin clasificar</option>
                          {clasificaciones.filter(c => c.activo || c.id === v.clasificacion_id).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                        </select>
                        <span className="mb-2 ml-1 inline-block text-[10px] font-black uppercase text-gray-500">{v.categoria || 'Sin categoría'}</span>
                        <div className="flex flex-wrap gap-1.5 items-center">
                          <input
                            aria-label="Talla"
                            placeholder="Sin talla"
                            disabled={v.archivado}
                            value={editState[v.id]?.talla !== undefined ? editState[v.id].talla : (v.talla || '')}
                            onChange={(e) => handleEditChange(v.id, 'talla', e.target.value.toUpperCase())}
                            className="w-20 px-2 py-1 bg-indigo-50 text-indigo-600 placeholder:text-indigo-300 rounded text-[10px] font-black uppercase border border-indigo-100 outline-none focus:border-indigo-300"
                          />
                          <input
                            aria-label="Color"
                            placeholder="Sin color"
                            disabled={v.archivado}
                            value={editState[v.id]?.color !== undefined ? editState[v.id].color : (v.color || '')}
                            onChange={(e) => handleEditChange(v.id, 'color', e.target.value.toUpperCase())}
                            className="w-28 px-2 py-1 bg-rose-50 text-rose-600 placeholder:text-rose-300 rounded text-[10px] font-black uppercase border border-rose-100 outline-none focus:border-rose-300"
                          />
                        </div>
                      </td>
                      <td className="px-3 py-4" onClick={(e) => e.stopPropagation()}>
                        <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Alquiler</label>
                        <div className="flex items-center gap-1 border border-gray-200 bg-white rounded-lg px-2 focus-within:ring-2 focus-within:ring-rose-200 transition-all text-sm w-32 mb-2">
                          <span className="text-gray-400 font-bold">$</span>
                          <input 
                            type="text" inputMode="numeric"
                            className="bg-transparent w-full py-1.5 text-gray-700 font-bold outline-none"
                            value={miles(editState[v.id]?.precio_sugerido !== undefined ? editState[v.id].precio_sugerido : (v.precio_sugerido || 0))}
                            onChange={(e) => handleEditChange(v.id, 'precio_sugerido', soloDigitos(e.target.value))}
                            placeholder="0"
                          />
                        </div>
                        <label className="block text-[9px] font-black text-gray-400 uppercase tracking-widest mb-1">Venta</label>
                        <div className="flex items-center gap-1 border border-gray-200 bg-white rounded-lg px-2 focus-within:ring-2 focus-within:ring-rose-200 transition-all text-sm w-32">
                          <span className="text-gray-400 font-bold">$</span>
                          <input 
                            type="text" inputMode="numeric"
                            className="bg-transparent w-full py-1.5 text-gray-700 font-bold outline-none"
                            value={miles(editState[v.id]?.precio_venta !== undefined ? (editState[v.id].precio_venta ?? '') : (v.precio_venta ?? ''))}
                            onChange={(e) => handleEditChange(v.id, 'precio_venta', soloDigitos(e.target.value))}
                            placeholder="—"
                          />
                        </div>
                      </td>
                      <td className="px-3 py-4 text-center">
                         <div className="w-16 mx-auto">
                            <input 
                              type="number"
                              min="0"
                              className="w-full bg-white border border-gray-200 rounded-lg px-2 py-2 text-center text-sm font-black text-gray-700 outline-none focus:ring-2 focus:ring-rose-200"
                              value={editState[v.id]?.stock_total !== undefined ? editState[v.id].stock_total : (v.stock_total || 0)}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => handleEditChange(v.id, 'stock_total', e.target.value)}
                            />
                         </div>
                      </td>
                      <td className="px-3 py-4 min-w-[10rem]">
                        <div className="flex flex-col gap-2">
                          <div className="relative group/select">
                            <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-3 h-3 text-rose-400 z-10" />
                            <select 
                              className="w-full bg-white border border-gray-200 hover:border-rose-300 rounded-xl pl-8 pr-8 py-2.5 text-[10px] font-black text-gray-700 outline-none focus:ring-2 focus:ring-rose-200 transition-all cursor-pointer appearance-none shadow-sm hover:bg-rose-50/50"
                              value={v.sede_actual_id || ''}
                              disabled={updatingId === v.id}
                              onChange={(e) => {
                                if (window.confirm(sedes.some(s => s.id === v.sede_actual_id) ? `Para mover ${v.codigo} a otra sede se crea una solicitud en Traslados (préstamo o definitivo). ¿Abrir la solicitud?` : `¿Asignar esta sede a ${v.codigo}? El estado no cambia.`)) {
                                  changeSede(v, e.target.value);
                                }
                              }}
                              onClick={(e) => e.stopPropagation()}
                            >
                               <option value="">Sin Asignar</option>
                               {sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                            </select>
                            <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-gray-400 group-hover/select:text-rose-500 transition-colors pointer-events-none" />
                          </div>
                          <span className={`px-3 py-1 rounded-full text-[9px] font-black uppercase tracking-widest border text-center ${
                            v.estado === 'De Baja' || v.estado === 'Dañado/Baja'
                            ? 'bg-rose-600 text-white border-rose-700 shadow-sm'
                            : v.estado === 'Vendido'
                            ? 'bg-gray-800 text-white border-gray-900'
                            : v.estado === 'Traslado' 
                            ? 'bg-amber-100 text-amber-700 border-amber-200' 
                            : 'bg-emerald-100 text-emerald-700 border-emerald-200'
                          }`}>
                            {v.estado === 'De Baja' ? '⛔ DE BAJA' : (v.estado || 'Disponible')}
                          </span>
                        </div>
                      </td>
                      <td className="sticky right-0 z-[1] bg-white group-hover:bg-rose-50 px-3 py-4 text-center" onClick={(e) => e.stopPropagation()}>
                        <details className="relative inline-block text-left">
                          <summary className="list-none cursor-pointer w-10 h-10 rounded-xl bg-gray-50 hover:bg-gray-100 text-gray-600 font-black text-lg flex items-center justify-center" aria-label="Acciones">⋯</summary>
                          <div className="absolute right-0 z-30 mt-2 w-52 rounded-2xl bg-white shadow-xl border border-gray-100 p-1">
                            <button onClick={() => handleSaveVestido(v.id)} disabled={!editState[v.id] || updatingId === v.id} className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold text-gray-700 hover:bg-blue-50 disabled:opacity-40">
                              {updatingId === v.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Package className="w-4 h-4 text-blue-500" />} Guardar cambios
                            </button>
                            {v.archivado ? (
                              <button onClick={() => handleRestoreVestido(v.id, v.codigo)} disabled={updatingId === v.id} className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold text-emerald-700 hover:bg-emerald-50" title={v.motivo_archivo ? `Archivado: ${v.motivo_archivo}` : undefined}>
                                <ArchiveRestore className="w-4 h-4" /> Restaurar código
                              </button>
                            ) : (
                              <button onClick={() => handleDeleteVestido(v.id, v.codigo)} disabled={updatingId === v.id} className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50">
                                <Trash2 className="w-4 h-4" /> Eliminar o archivar
                              </button>
                            )}
                            {canEditSavedRecords(user, userPermissions) && !v.archivado && (
                              v.estado === 'Vendido' ? (
                                <button onClick={() => { setRollbackDress(v); setShowRollbackModal(true); }} disabled={updatingId === v.id} className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold text-rose-600 hover:bg-rose-50">
                                  <RotateCcw className="w-4 h-4" /> Revertir venta
                                </button>
                              ) : (<>
                                {v.estado !== 'Dañado/Baja' && (
                                <button onClick={() => handleVenderVestido(v)} disabled={updatingId === v.id} className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold text-emerald-700 hover:bg-emerald-50 transition-all disabled:opacity-50">
                                  <ShoppingBag className="w-4 h-4" /> Vender vestido
                                </button>
                                )}
                                <button onClick={() => handleDeBajaVestido(v.id, v.codigo)} disabled={updatingId === v.id || v.estado === 'Dañado/Baja'} className="w-full flex items-center gap-2 px-3 py-2.5 rounded-xl text-xs font-bold text-orange-600 hover:bg-orange-50 disabled:opacity-40">
                                  <ShieldAlert className="w-4 h-4" /> Dar de baja
                                </button>
                              </>)
                            )}
                          </div>
                        </details>
                      </td>
                    </tr>
                  ))}
                  {filtered.length === 0 && (
                    <tr>
                      <td colSpan={6} className="px-8 py-20 text-center">
                        <Package className="w-16 h-16 text-gray-100 mx-auto mb-4" />
                        <p className="text-gray-400 font-bold">{showArchived ? 'No hay códigos archivados con estos filtros.' : 'No se encontraron vestidos en el inventario.'}</p>
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        )}
        {(
          <div className={`grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-6 ${viewMode === 'table' ? 'min-[900px]:hidden' : ''}`}>
            {filtered.map((v) => (
              <div 
                key={v.id} 
                className="bg-white p-6 rounded-[2.5rem] shadow-sm border border-gray-100 hover:shadow-xl hover:scale-[1.02] transition-all group cursor-pointer"
                onClick={() => openDossier(v)}
              >
                <div className="flex justify-between items-start mb-4">
                  {fotoDe(v) ? <DressThumb src={fotoDe(v)!} alt={v.nombre || v.codigo} onClick={() => openDossier(v)} className="w-24 h-32 rounded-2xl object-cover shadow-sm border border-gray-100" />
                  : <div 
                    className="w-14 h-14 bg-rose-100 text-rose-500 rounded-3xl flex items-center justify-center text-xl font-black shadow-inner rotate-3 group-hover:rotate-0 transition-transform"
                    onClick={() => openDossier(v)}
                  >
                    {v.codigo?.substring(0, 2) || '??'}
                  </div>}
                  <span className="text-[10px] font-black tracking-widest text-gray-300 uppercase">STOCK</span>
                </div>
                <h3 className="text-xl font-black text-gray-900 tracking-tighter uppercase mb-1">{v.codigo}</h3>
                {!v.archivado && <div className="mb-2"><FichaMarca v={v} /></div>}
                <p className="text-[10px] font-black text-rose-600 uppercase tracking-widest mb-6 italic">{clasificacionNombre(v.clasificacion_id) || 'Sin Clasificar'}{v.categoria ? ` · ${v.categoria}` : ''}{v.archivado ? ' · Archivado' : ''}</p>
                <p className="text-sm font-bold text-gray-600 -mt-4 mb-2 break-words">{v.nombre || 'Sin descripción'}{v.talla || v.color ? ` · Talla ${v.talla || '—'} · ${v.color || '—'}` : ''}</p>
                {canEditDress(v) && !v.archivado && <button type="button" onClick={(e) => { e.stopPropagation(); setEditingDress(v); }} className="mb-4 px-4 py-2 rounded-xl bg-rose-50 text-rose-600 text-[10px] font-black uppercase tracking-widest">Editar referencia y descripción</button>}
                
                <div className="space-y-4 pt-4 border-t border-gray-50">
                  {v.estado === 'De Baja' && (
                    <div className="bg-rose-600 text-white p-3 rounded-2xl mb-2 text-center animate-pulse">
                      <p className="text-[10px] font-black uppercase tracking-[0.2em]">⚠️ FUERA DE SERVICIO</p>
                    </div>
                  )}
                  <div className="grid grid-cols-2 gap-2 pb-4">
                     <div>
                       <span className="block text-[9px] text-gray-400 font-bold uppercase mb-1">Stock</span>
                       <input 
                         type="number"
                         className="w-full bg-gray-50 border border-gray-100 rounded-lg px-3 py-2 text-center text-xs font-black text-gray-700 outline-none focus:ring-2 focus:ring-rose-200"
                         value={editState[v.id]?.stock_total !== undefined ? editState[v.id].stock_total : (v.stock_total || 0)}
                         onChange={(e) => handleEditChange(v.id, 'stock_total', e.target.value)}
                       />
                     </div>
                     <div>
                       <span className="block text-[9px] text-gray-400 font-bold uppercase mb-1">Precio sugerido alquiler</span>
                       <div className="flex items-center gap-1 bg-gray-50 border border-gray-100 rounded-lg px-2 overflow-hidden focus-within:ring-2 focus-within:ring-rose-200">
                          <span className="text-gray-400 text-xs font-bold">$</span>
                          <input 
                            type="text" inputMode="numeric"
                            className="w-full text-xs font-black text-gray-700 bg-transparent py-2 outline-none"
                            value={miles(editState[v.id]?.precio_sugerido !== undefined ? editState[v.id].precio_sugerido : (v.precio_sugerido || 0))}
                            onChange={(e) => handleEditChange(v.id, 'precio_sugerido', soloDigitos(e.target.value))}
                          />
                       </div>
                     </div>
                     <div>
                       <span className="block text-[9px] text-gray-400 font-bold uppercase mb-1">Precio de venta sugerido</span>
                       <div className="flex items-center gap-1 bg-gray-50 border border-gray-100 rounded-lg px-2 overflow-hidden focus-within:ring-2 focus-within:ring-rose-200">
                          <span className="text-gray-400 text-xs font-bold">$</span>
                          <input 
                            type="text" inputMode="numeric"
                            className="w-full text-xs font-black text-gray-700 bg-transparent py-2 outline-none"
                            value={miles(editState[v.id]?.precio_venta !== undefined ? (editState[v.id].precio_venta ?? '') : (v.precio_venta ?? ''))}
                            onChange={(e) => handleEditChange(v.id, 'precio_venta', soloDigitos(e.target.value))}
                            placeholder="—"
                          />
                       </div>
                     </div>
                  </div>

                  <div className="space-y-2 pt-4 border-t border-gray-50">
                      <label className="text-[9px] font-black text-gray-400 uppercase tracking-widest ml-1">Sede / Ubicación</label>
                      <div className="relative group/select">
                        <MapPin className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-rose-400 z-10" />
                        <select 
                          className="w-full bg-white border border-gray-200 hover:border-rose-300 rounded-xl pl-10 pr-12 py-3 text-xs font-black text-gray-700 outline-none focus:ring-2 focus:ring-rose-200 transition-all cursor-pointer appearance-none shadow-sm hover:bg-rose-50/50"
                          value={v.sede_actual_id || ''}
                          disabled={updatingId === v.id}
                          onChange={(e) => {
                            if (window.confirm(sedes.some(s => s.id === v.sede_actual_id) ? `Para mover ${v.codigo} a otra sede se crea una solicitud en Traslados (préstamo o definitivo). ¿Abrir la solicitud?` : `¿Asignar esta sede a ${v.codigo}? El estado no cambia.`)) {
                              changeSede(v, e.target.value);
                            }
                          }}
                        >
                           <option value="">Sin Asignar</option>
                           {sedes.map(s => <option key={s.id} value={s.id}>{s.nombre}</option>)}
                        </select>
                        <ChevronDown className="absolute right-4 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-400 group-hover/select:text-rose-500 transition-colors pointer-events-none" />
                      </div>
                  </div>

                  <div className="flex items-center justify-between gap-3 pt-6">
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        handleSaveVestido(v.id);
                      }}
                      disabled={!editState[v.id] || updatingId === v.id}
                      className="flex-1 py-4 min-h-12 bg-blue-500 hover:bg-blue-600 disabled:bg-gray-200 text-white rounded-xl font-black text-[10px] uppercase tracking-widest shadow-lg shadow-blue-100 transition-all flex items-center justify-center gap-2"
                    >
                      {updatingId === v.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                      GUARDAR
                    </button>
                    <button 
                      onClick={(e) => {
                        e.stopPropagation();
                        if (v.archivado) handleRestoreVestido(v.id, v.codigo); else handleDeleteVestido(v.id, v.codigo);
                      }}
                      disabled={updatingId === v.id}
                      className={`p-4 min-w-12 min-h-12 rounded-xl transition-all ${v.archivado ? 'bg-emerald-50 hover:bg-emerald-100 text-emerald-600' : 'bg-rose-50 hover:bg-rose-100 text-rose-500'}`}
                      title={v.archivado ? 'Restaurar código' : 'Eliminar o archivar código'}
                    >
                      {v.archivado ? <ArchiveRestore className="w-4 h-4" /> : <Trash2 className="w-4 h-4" />}
                    </button>
                    {canEditSavedRecords(user, userPermissions) && !v.archivado && (
                      v.estado === 'Vendido' ? (
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            setRollbackDress(v);
                            setShowRollbackModal(true);
                          }}
                          disabled={updatingId === v.id}
                          className="p-4 min-w-12 min-h-12 bg-rose-50 hover:bg-rose-100 text-rose-600 rounded-xl transition-all active:scale-95 group animate-pulse"
                          title="Revertir Venta"
                        >
                          <RotateCcw className="w-4 h-4" />
                        </button>
                      ) : (<>
                        {v.estado !== 'Dañado/Baja' && (
                        <button
                          onClick={(e) => { e.stopPropagation(); handleVenderVestido(v); }}
                          disabled={updatingId === v.id}
                          className="p-4 min-w-12 min-h-12 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-xl transition-all"
                          title="Vender vestido"
                        >
                          <ShoppingBag className="w-4 h-4" />
                        </button>
                        )}
                        <button 
                          onClick={(e) => {
                            e.stopPropagation();
                            handleDeBajaVestido(v.id, v.codigo);
                          }}
                          disabled={updatingId === v.id || v.estado === 'Dañado/Baja'}
                          className="p-4 min-w-12 min-h-12 bg-orange-50 hover:bg-orange-100 text-orange-600 rounded-xl transition-all"
                          title="Dar de Baja"
                        >
                          <ShieldAlert className="w-4 h-4" />
                        </button>
                      </>)
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        </>)}

        </div>
      </main>

      {removalTarget && (
        <DressRemovalDialog
          dress={removalTarget}
          onClose={() => setRemovalTarget(null)}
          onDone={(message) => {
            setRemovalTarget(null);
            toast.success(message);
            loadData();
          }}
        />
      )}

      {/* Modal de Traslado */}
      {showTransferModal && transferVestido && (
        <div className="fixed inset-0 z-[110] flex items-center justify-center p-4 bg-gray-900/60 backdrop-blur-sm animate-in fade-in duration-300">
          <div className="bg-white w-full max-w-lg rounded-[2.5rem] shadow-2xl border border-gray-100 overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="bg-amber-500 p-6 text-center">
               <h2 className="text-xl font-black text-white uppercase tracking-tight">Confirmar Traslado Físico</h2>
               <p className="text-amber-100 text-[10px] font-bold uppercase tracking-widest mt-1">
                 {transferVestido.codigo} ➔ {sedes.find(s => s.id === transferTargetSede)?.nombre}
               </p>
            </div>
            <div className="p-8 space-y-4">
               <div>
                  <label className="block text-xs font-black text-gray-700 uppercase tracking-widest mb-2 ml-1">Motivo del Traslado *</label>
                  <textarea 
                    value={transferForm.motivo}
                    onChange={e => setTransferForm({...transferForm, motivo: e.target.value})}
                    placeholder="Ej: Baja rotación en sede actual, requerido para evento urgente..."
                    className="w-full p-4 bg-gray-50 border-2 border-gray-100 rounded-2xl focus:border-amber-500 transition-all text-sm font-bold text-gray-800"
                    rows={3}
                  />
               </div>
               <div className="grid grid-cols-2 gap-4">
                 <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2 ml-1">Realizado Por *</label>
                    <select 
                      value={transferForm.realizado_por}
                      onChange={e => setTransferForm({...transferForm, realizado_por: e.target.value})}
                      className="w-full p-3 bg-gray-50 border-2 border-gray-100 rounded-xl focus:border-amber-500 text-xs font-bold text-gray-800"
                    >
                      <option value="">Seleccionar...</option>
                      {profilesList.map(p => <option key={p.id} value={p.id}>{p.nombre || p.email} ({p.rol || 'Usuario'})</option>)}
                    </select>
                 </div>
                 <div>
                    <label className="block text-[10px] font-black text-gray-500 uppercase tracking-widest mb-2 ml-1">Autorizado Por *</label>
                    <select 
                      value={transferForm.autorizado_por}
                      onChange={e => setTransferForm({...transferForm, autorizado_por: e.target.value})}
                      className="w-full p-3 bg-gray-50 border-2 border-gray-100 rounded-xl focus:border-amber-500 text-xs font-bold text-gray-800"
                    >
                      <option value="">Seleccionar...</option>
                      {profilesList
                        .filter(p => ['administrativo', 'director', 'gerente', 'administrador', 'admin'].includes((p.rol || '').toLowerCase()))
                        .map(p => <option key={p.id} value={p.id}>{p.nombre || p.email} ({p.rol || 'Admin'})</option>)}
                    </select>
                 </div>
               </div>
               
               <div className="flex gap-4 pt-4">
                  <button 
                    onClick={() => {
                      setShowTransferModal(false);
                      setTransferVestido(null);
                      setTransferTargetSede('');
                    }}
                    className="flex-1 py-4 bg-gray-100 hover:bg-gray-200 text-gray-700 font-black rounded-2xl transition-all uppercase text-xs"
                  >
                    Cancelar
                  </button>
                  <button 
                    onClick={confirmTransfer}
                    className="flex-[2] py-4 bg-amber-500 hover:bg-amber-600 text-white font-black rounded-2xl shadow-lg shadow-amber-200 transition-all flex items-center justify-center gap-2 uppercase text-xs"
                  >
                    <ArrowLeftRight size={16} /> Procesar Traslado
                  </button>
               </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Reversión de Venta (Rollback) */}
      {showRollbackModal && rollbackDress && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4 bg-gray-900/60 backdrop-blur-sm animate-in fade-in duration-300">
          <div className="bg-white w-full max-w-md rounded-[2.5rem] shadow-2xl border border-gray-100 overflow-hidden animate-in zoom-in-95 duration-200">
            <div className="bg-rose-600 p-6 text-center">
               <h2 className="text-xl font-black text-white uppercase tracking-tight">Confirmar Reversión de Venta</h2>
               <p className="text-rose-100 text-[10px] font-bold uppercase tracking-widest mt-1">
                 {rollbackDress.codigo} ➔ Disponible
               </p>
            </div>
            <div className="p-8 space-y-6">
               <div className="text-center">
                 <p className="text-gray-600 text-sm font-medium">
                   ¿Estás seguro de revertir la venta del vestido <strong>{rollbackDress.codigo}</strong>?
                 </p>
                 <p className="text-gray-400 text-xs mt-2">
                   Esta acción actualizará su estado a <strong>Disponible</strong> en el inventario.
                 </p>
               </div>
               
               <div className="flex gap-4">
                  <button 
                    onClick={() => {
                      setShowRollbackModal(false);
                      setRollbackDress(null);
                    }}
                    disabled={rollbackLoading}
                    className="flex-1 py-4 bg-gray-100 hover:bg-gray-200 text-gray-700 font-black rounded-2xl transition-all uppercase text-xs disabled:opacity-50"
                  >
                    Cancelar
                  </button>
                  <button 
                    onClick={confirmRollback}
                    disabled={rollbackLoading}
                    className="flex-[2] py-4 bg-rose-600 hover:bg-rose-700 text-white font-black rounded-2xl shadow-lg shadow-rose-200 transition-all flex items-center justify-center gap-2 uppercase text-xs disabled:opacity-50"
                  >
                    {rollbackLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <RotateCcw size={16} />}
                    Revertir Venta
                  </button>
               </div>
            </div>
          </div>
        </div>
      )}

      {/* -- EXPEDIENTE DE PRENDA (DOSSIER DRAWER) -- */}
      {dossierOpen && selectedDressDossier && (
        <div className="fixed inset-0 z-[200] overflow-hidden">
           <div className="absolute inset-0 bg-gray-900/60 backdrop-blur-sm transition-opacity" onClick={() => setDossierOpen(false)} />
           
           <div className="absolute inset-y-0 right-0 max-w-full flex">
              <div className="w-screen max-w-xl bg-white shadow-2xl flex flex-col animate-in slide-in-from-right duration-500">
                 {/* Header Dossier */}
                 <div className="relative h-48 bg-rose-500 overflow-hidden shrink-0">
                    <div className="absolute inset-0 opacity-20 bg-[radial-gradient(circle_at_center,_var(--tw-gradient-stops))] from-white via-transparent to-transparent"></div>
                    <div className="absolute bottom-0 left-0 right-0 p-8 text-white z-10">
                       <p className="text-[10px] font-black uppercase tracking-[0.3em] text-rose-100 mb-2">Expediente Oficial de Prenda</p>
                       <h2 className="text-4xl font-black tracking-tighter leading-none mb-1">{selectedDressDossier.codigo}</h2>
                       <p className="text-rose-50 font-bold opacity-90 uppercase tracking-widest text-xs">{selectedDressDossier.nombre || 'VESTIDO SIN NOMBRE'}</p>
                    </div>
                    <button
                      onClick={() => dressQrImage(selectedDressDossier).then(setQrView).catch(e => toast.error(e.message))}
                      className="absolute top-6 right-20 px-3 py-2 bg-black/20 hover:bg-black/40 text-white rounded-full transition-all z-20 flex items-center gap-1 text-xs font-black"
                      title="Ver QR"
                    >
                      <QrCode size={16} /> QR
                    </button>
                    {qrView && createPortal(
                      <div className="fixed inset-0 z-[300] bg-black/80 flex flex-col items-center justify-center gap-4 p-6" onClick={() => setQrView('')}>
                        <div className="bg-white rounded-3xl p-5 w-full max-w-sm text-center" onClick={e => e.stopPropagation()}>
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={qrView} alt={`QR ${selectedDressDossier.codigo}`} className="w-full h-auto" />
                          <p className="mt-2 text-2xl font-black text-gray-900">{selectedDressDossier.codigo}</p>
                          <div className="mt-4 flex gap-2">
                            <button type="button" onClick={() => downloadDressQr(selectedDressDossier).catch(e => toast.error(e.message))} className="flex-1 px-4 py-3 rounded-2xl border border-gray-200 text-xs font-black uppercase">Descargar</button>
                            <button type="button" onClick={() => setQrView('')} className="flex-1 px-4 py-3 rounded-2xl bg-gray-900 text-white text-xs font-black uppercase">Cerrar</button>
                          </div>
                        </div>
                      </div>, document.body
                    )}
                    <button 
                      onClick={() => setDossierOpen(false)}
                      className="absolute top-6 right-6 p-2 bg-black/20 hover:bg-black/40 text-white rounded-full transition-all z-20"
                    >
                      <X size={20} />
                    </button>
                    {/* Badge Estado */}
                    <div className="absolute top-6 left-8 px-4 py-1.5 bg-white rounded-full shadow-lg">
                       <span className={`text-[10px] font-black uppercase tracking-widest ${
                         ['De Baja', 'Dañado/Baja'].includes(selectedDressDossier.estado) ? 'text-rose-600' : 'text-emerald-600'
                       }`}>
                         ● {selectedDressDossier.estado || 'DISPONIBLE'}
                       </span>
                    </div>
                 </div>

                 {/* Content Area */}
                 <div className="flex-1 overflow-y-auto custom-scrollbar p-8 bg-[#f8fafc]">
                    <DressPhotos dress={selectedDressDossier} canEdit={canEditDress(selectedDressDossier)} onSaved={(patch) => { setSelectedDressDossier((d: Record<string, unknown>) => ({ ...d, ...patch })); setVestidos(prev => prev.map(v => v.id === selectedDressDossier.id ? { ...v, ...patch } : v)); }} />
                    <FichaExcepcion dress={selectedDressDossier} isAdmin={String(user?.rol || '').toLowerCase() === 'admin'} />
                    
                    {/* Atributos Quick View */}
                    <div className="grid grid-cols-4 gap-3 mb-8">
                       {[
                         { label: 'Talla', val: selectedDressDossier.talla || 'N/A', icon: LayoutGrid, color: 'indigo' },
                         { label: 'Color', val: selectedDressDossier.color || 'N/A', icon: Filter, color: 'rose' },
                         { label: 'Sede', val: selectedDressDossier.sede?.nombre || 'N/A', icon: MapPin, color: 'amber' },
                         { label: 'Categoría', val: selectedDressDossier.categoria || 'Sin categoría', icon: Filter, color: 'rose' },
                         { label: 'Garantía', val: '$0', icon: ShieldAlert, color: 'gray' }
                       ].map((atr, i) => (
                         <div key={i} className="bg-white p-3 rounded-2xl border border-gray-100 shadow-sm text-center shadow-indigo-100/10 hover:shadow-md transition-shadow">
                            <div className={`p-1.5 bg-${atr.color}-50 text-${atr.color}-500 rounded-lg w-fit mx-auto mb-2`}>
                               <atr.icon size={14} />
                            </div>
                            <p className="text-[8px] font-black text-gray-400 uppercase tracking-tighter mb-0.5">{atr.label}</p>
                            <p className="text-[11px] font-black text-gray-900 truncate">{atr.val}</p>
                         </div>
                       ))}
                    </div>

                    {/* Tabs Navigation */}
                    <div className="flex items-center gap-1 bg-gray-200/50 p-1 rounded-2xl mb-6 shadow-inner border border-gray-100 font-black text-[10px] uppercase tracking-tighter overflow-x-auto">
                       {[
                         { id: 'alquileres', label: 'Alquileres', icon: ListIcon },
                         { id: 'mantenimiento', label: 'Mantenimiento', icon: Package },
                         { id: 'estadisticas', label: 'Historial', icon: TrendingUp },
                         { id: 'traslados', label: 'Traslados', icon: ArrowLeftRight }
                       ].map(t => (
                         <button 
                           key={t.id}
                           onClick={() => setActiveDossierTab(t.id as any)}
                           className={`flex-1 flex items-center justify-center gap-2 py-2.5 rounded-xl transition-all ${
                             activeDossierTab === t.id ? 'bg-white text-rose-600 shadow-sm' : 'text-gray-400 hover:text-gray-600'
                           }`}
                         >
                           <t.icon size={14} /> {t.label}
                         </button>
                       ))}
                    </div>

                    {/* Tab Content */}
                    <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
                       {dossierLoading ? (
                         <div className="py-20 flex flex-col items-center gap-4 text-gray-400">
                            <Loader2 className="w-10 h-10 animate-spin text-rose-500" />
                            <p className="font-black text-[10px] uppercase tracking-[0.3em]">Sincronizando Hoja de Vida...</p>
                         </div>
                       ) : (
                         <>
                           {activeDossierTab === 'alquileres' && (
                             <div className="space-y-4">
                                {dossierRentals.length === 0 ? (
                                   <div className="py-12 text-center bg-white rounded-3xl border border-dashed border-gray-200">
                                      <p className="text-gray-400 font-bold text-xs">Aún no tiene historial de alquileres registrados.</p>
                                   </div>
                                ) : (
                                  dossierRentals.map((r, i) => {
                                    const c = r.contratos;
                                    return (
                                      <div key={i} className="bg-white p-5 rounded-3xl border border-gray-100 shadow-sm flex items-start gap-4 group hover:border-rose-100 transition-colors">
                                         <div className="p-3 bg-rose-50 text-rose-500 rounded-2xl group-hover:scale-110 transition-transform">
                                            <FileText size={18} />
                                         </div>
                                         <div className="flex-1">
                                            <div className="flex justify-between items-start mb-1">
                                               <h4 className="font-black text-gray-900 text-sm tracking-tight">{c?.numero_contrato || 'CTR-N/A'}</h4>
                                               <span className="text-[10px] font-black text-rose-500 bg-rose-50 px-2 py-0.5 rounded uppercase tracking-widest">{c?.estado || 'S/E'}</span>
                                            </div>
                                            <p className="text-[11px] font-bold text-gray-600 mb-2">{c?.cliente_nombre || 'Cliente Final'}</p>
                                            <div className="flex items-center gap-3 text-[9px] font-black text-gray-400 uppercase tracking-widest">
                                               <span className="flex items-center gap-1"><MapPin size={10} /> {c?.fecha_evento ? new Date(c.fecha_evento).toLocaleDateString() : 'N/A'}</span>
                                               <span className="flex items-center gap-1"><ArrowLeftRight size={10} /> Salida: {c?.fecha_entrega_envio ? new Date(c.fecha_entrega_envio).toLocaleDateString() : 'N/A'}</span>
                                            </div>
                                         </div>
                                      </div>
                                    );
                                  })
                                )}
                             </div>
                           )}

                           {activeDossierTab === 'mantenimiento' && (
                             <div className="space-y-4">
                                {dossierMaintenance.length === 0 ? (
                                   <div className="py-12 text-center bg-white rounded-3xl border border-dashed border-gray-200">
                                      <p className="text-gray-400 font-bold text-xs">Sin registros de intervenciones técnicas.</p>
                                   </div>
                                ) : (
                                  dossierMaintenance.map((m, i) => (
                                    <div key={i} className="bg-white p-5 rounded-3xl border border-gray-100 shadow-sm flex items-start gap-4">
                                       <div className={`p-3 rounded-2xl ${m.tipo === 'LAVANDERÍA' ? 'bg-blue-50 text-blue-500' : 'bg-amber-50 text-amber-500'}`}>
                                          <Package size={18} />
                                       </div>
                                       <div className="flex-1 text-sm">
                                          <div className="flex justify-between mb-1">
                                             <span className="font-black text-gray-900 uppercase tracking-tighter">{m.tipo}</span>
                                             <span className="text-[9px] text-gray-400 font-bold">{new Date(m.created_at).toLocaleDateString()}</span>
                                          </div>
                                          <p className="text-[11px] text-gray-500 font-bold opacity-80 uppercase tracking-widest mb-2 leading-tight">Estado: {m.estado}</p>
                                          <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 italic text-[10px] text-gray-600">
                                             {m.trabajo || m.descripcion_danos || 'Sin anotaciones.'}{m.costo ? ` · $${Math.round(Number(m.costo)).toLocaleString('es-CO')}` : ''}{m.estado_pago ? ` · pago: ${m.estado_pago}` : ''}
                                          </div>
                                          <div className="mt-2"><ArregloFotos antes={m.fotos_antes} despues={m.fotos_despues} /></div>
                                       </div>
                                    </div>
                                  ))
                                )}
                             </div>
                           )}

                           {activeDossierTab === 'traslados' && (
                             <div className="space-y-4">
                                {dossierTransfers.length === 0 ? (
                                   <div className="py-12 text-center bg-white rounded-3xl border border-dashed border-gray-200">
                                      <p className="text-gray-400 font-bold text-xs">Sin registros de traslados.</p>
                                   </div>
                                ) : (
                                  dossierTransfers.map((t, i) => {
                                    const origen = sedes.find(s => s.id === t.sede_origen_id)?.nombre || 'Desconocido';
                                    const destino = sedes.find(s => s.id === t.sede_destino_id)?.nombre || 'Desconocido';
                                    return (
                                      <div key={i} className="bg-white p-5 rounded-3xl border border-gray-100 shadow-sm flex items-start gap-4">
                                         <div className="p-3 bg-amber-50 text-amber-500 rounded-2xl">
                                            <ArrowLeftRight size={18} />
                                         </div>
                                         <div className="flex-1 text-sm">
                                            <div className="flex justify-between mb-1">
                                               <span className="font-black text-gray-900 uppercase tracking-tighter">
                                                  {origen} ➔ {destino}
                                               </span>
                                               <span className="text-[9px] text-gray-400 font-bold">{new Date(t.created_at).toLocaleDateString()}</span>
                                            </div>
                                            <p className="text-[11px] text-gray-500 font-bold opacity-80 uppercase tracking-widest mb-1 leading-tight">
                                               Realizado por: <span className="text-gray-800">{profilesList.find(p => p.id === t.realizado_por)?.nombre || t.realizado_por}</span> | Aut: <span className="text-gray-800">{profilesList.find(p => p.id === t.autorizado_por)?.nombre || t.autorizado_por}</span>
                                            </p>
                                            <div className="p-3 bg-gray-50 rounded-xl border border-gray-100 italic text-[10px] text-gray-600">
                                               "{t.motivo}"
                                            </div>
                                         </div>
                                      </div>
                                    );
                                  })
                                )}
                             </div>
                           )}

                           {activeDossierTab === 'estadisticas' && selectedDressDossier?.id && <VestidoHistorial vestidoId={selectedDressDossier.id} />}
                         </>
                       )}
                    </div>
                 </div>

                 {/* Footer Action */}
                 <div className="p-8 border-t border-gray-100 bg-white">
                    <button 
                      onClick={() => setDossierOpen(false)}
                      className="w-full py-5 bg-gray-900 text-white rounded-2xl font-black text-sm uppercase tracking-[0.3em] shadow-xl hover:bg-black transition-all active:scale-95"
                    >
                      Cerrar Expediente
                    </button>
                 </div>
              </div>
           </div>
        </div>
      )}

    </div>
  );
}


/** Dress code: uppercase letters, numbers and dashes only (no spaces or descriptions). */
function cleanDressCode(v: string) { return v.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 20); }
/** Required fields of a new dress, in the form order. */
/** What is wrong in a dress form, each with what to fix. New dresses also need the 3 photos. */
function dressMissing(d: { codigo: string; clasificacion_id: string; nombre: string; talla: string; color: string; precio: string; sede_actual_id: string; precio_venta?: string; para_alquiler?: boolean; para_venta?: boolean; estilo?: Estilo }, fotos?: Partial<Record<string, File>>) {
  const alquiler = d.para_alquiler !== false, venta = !!d.para_venta, out: string[] = [];
  if (d.codigo.length < 2) out.push('Código: escribe la referencia del vestido (mínimo 2 caracteres, ej.: CD384A).');
  else if (!/^[A-Z0-9][A-Z0-9-]{1,19}$/.test(d.codigo)) out.push('Código: debe empezar por letra o número y tener solo letras, números o guiones, sin espacios (máximo 20).');
  if (!d.clasificacion_id) out.push('Clasificación: elige si es XV Años, Gala, Novia, Pajecita u otro.');
  if (d.nombre.trim().length < 3) out.push('Nombre: escribe una descripción de al menos 3 letras.');
  if (!d.talla.trim()) out.push('Talla: escribe la talla (ej.: S, M, 10).');
  if (!d.color.trim()) out.push('Color: escribe el color.');
  if (!alquiler && !venta) out.push('Disponible para: marca alquiler, venta o los dos.');
  if (alquiler && !(Number(d.precio) > 0)) out.push('Precio de alquiler: escribe un valor mayor a 0.');
  if (venta && !(Number(d.precio_venta) > 0)) out.push('Precio de venta: escribe un valor mayor a 0 (está marcado para venta).');
  if (!d.sede_actual_id) out.push('Sede base: elige la sede donde queda el vestido.');
  if (d.estilo) out.push(...estiloFalta(d.estilo));
  if (fotos) { const f = PHOTO_SLOTS.filter(([k]) => !fotos[k]).map(([, l]) => l); if (f.length) out.push(`Fotos: falta${f.length > 1 ? 'n' : ''} ${f.join(', ')}. Sube las 3 (frente, espalda y detalle).`); }
  return out;
}
/** Database errors in words that say what to correct. */
function dressSaveError(e: { code?: string; message?: string } | null | undefined, codigo: string) {
  const m = String(e?.message || '');
  if (e?.code === '23505' || /duplicate|unique/i.test(m)) return `Ya existe un vestido con el código ${codigo} en esa sede. Cambia el código (por ejemplo agrega una letra al final).`;
  if (e?.code === '42501' || /permission|policy|row-level/i.test(m)) return 'No tienes permiso para guardar vestidos en esa sede. Elige una sede tuya o pide acceso a administración.';
  if (e?.code === '23514' || /check constraint/i.test(m)) return 'Algún dato no tiene el formato permitido (precio, talla o estado). Revisa los campos y vuelve a guardar.';
  return `No se pudo guardar: ${m || 'error desconocido'}. Revisa los datos; si sigue, avísale a administración.`;
}
/** Red box listing what to fix before saving. */
function FixList({ items }: { items: string[] }) {
  if (!items.length) return null;
  return <div role="alert" className="rounded-2xl border border-rose-200 bg-rose-50 p-4 text-xs text-rose-700 space-y-1"><p className="font-black uppercase tracking-widest text-[10px]">Para guardar, corrige:</p><ul className="list-disc ml-4 space-y-0.5">{items.map(t => <li key={t}>{t}</li>)}</ul></div>;
}

type EditableDress = { piezas?: unknown; id: number; codigo: string; nombre: string | null; clasificacion_id: number | null; talla: string | null; color: string | null; precio_sugerido: number | null; precio_venta?: number | null; para_alquiler?: boolean | null; para_venta?: boolean | null };
/** Edit every data field of an existing dress (same rules as a new one; sede and estado keep their own flows). */
function EditDressModal({ dress, clasificaciones, onClose, onSaved }: { dress: EditableDress; clasificaciones: { id: number; nombre: string; activo: boolean }[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({ codigo: dress.codigo.trim(), clasificacion_id: dress.clasificacion_id ? String(dress.clasificacion_id) : '', nombre: dress.nombre || '', talla: dress.talla || '', color: dress.color || '', precio: dress.precio_sugerido ? String(dress.precio_sugerido) : '', precio_venta: dress.precio_venta ? String(dress.precio_venta) : '', sede_actual_id: 'x', para_alquiler: dress.para_alquiler !== false, para_venta: !!dress.para_venta , estilo: estiloDe(dress as never) });
  const [piezas, setPiezas] = useState<Pieza[] | null>(() => piezasDe(dress.piezas));
  const [saving, setSaving] = useState(false);
  // An old code with a format no longer allowed does not block editing other data (only a new code must follow the rule).
  const faltan = dressMissing(f).filter(m => !(m.startsWith('Código: debe') && f.codigo === dress.codigo.trim()));
  const save = async () => {
    if (faltan.length) { toast.error(`Para guardar, corrige: ${faltan.join(' ')}`); return; }
    if (f.codigo !== dress.codigo && !window.confirm(`¿Cambiar el código ${dress.codigo} por ${f.codigo}? Cambia también la etiqueta física del vestido.`)) return;
    setSaving(true);
    const changes: Record<string, unknown> = {};
    if (f.codigo !== dress.codigo) changes.codigo = f.codigo;
    if (f.nombre.trim() !== (dress.nombre || '')) changes.nombre = f.nombre.trim();
    if (Number(f.clasificacion_id) !== dress.clasificacion_id) changes.clasificacion_id = Number(f.clasificacion_id);
    if (f.talla.trim().toUpperCase() !== (dress.talla || '')) changes.talla = f.talla;
    if (f.color.trim().toUpperCase() !== (dress.color || '')) changes.color = f.color;
    if (Number(f.precio) !== Number(dress.precio_sugerido || 0)) changes.precio_sugerido = f.precio ? Number(f.precio) : null;
    if (f.para_alquiler !== (dress.para_alquiler !== false)) changes.para_alquiler = f.para_alquiler;
    if (f.para_venta !== !!dress.para_venta) changes.para_venta = f.para_venta;
    if ((f.precio_venta ? Number(f.precio_venta) : null) !== (dress.precio_venta ?? null)) changes.precio_venta = f.precio_venta ? Number(f.precio_venta) : null;
    { const o = estiloDe(dress as never); for (const k of ['silueta', 'corpino', 'escote', 'mangas'] as const) if (f.estilo[k] !== o[k]) changes[k] = f.estilo[k];
      if (f.estilo.tela !== o.tela) changes.tela = f.estilo.tela || null;
      if (f.estilo.detalles.join('|') !== o.detalles.join('|')) changes.detalles = f.estilo.detalles; }
    if (JSON.stringify(piezas) !== JSON.stringify(piezasDe(dress.piezas))) changes.piezas = piezas;
    if (!Object.keys(changes).length) { setSaving(false); onClose(); return; }
    const { error } = await supabase.from('vestidos').update(changes).eq('id', dress.id);
    setSaving(false);
    if (error) { toast.error(dressSaveError(error, f.codigo)); return; }
    toast.success('Vestido actualizado 💎');
    onSaved();
  };
  const input = 'w-full px-4 py-3 bg-gray-50 border border-gray-100 rounded-xl focus:ring-2 focus:ring-rose-200 font-bold text-gray-700 outline-none';
  const label = 'text-[10px] font-black text-gray-400 uppercase tracking-widest ml-1';
  return <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={onClose}>
    <div className="bg-white rounded-3xl w-full max-w-lg p-8 space-y-4 max-h-[92vh] overflow-y-auto" onClick={(e) => e.stopPropagation()}>
      <h2 className="text-xl font-black text-gray-900 uppercase">Editar vestido {dress.codigo}</h2>
      <div className="grid grid-cols-2 gap-4">
        <label className={label}>1. Código *<input className={input} value={f.codigo} onChange={(e) => setF({ ...f, codigo: cleanDressCode(e.target.value) })} /></label>
        <label className={label}>2. Clasificación *<select className={input} value={f.clasificacion_id} onChange={(e) => setF({ ...f, clasificacion_id: e.target.value })}><option value="">Selecciona...</option>{clasificaciones.filter(c => c.activo || String(c.id) === f.clasificacion_id).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}</select></label>
      </div>
      <label className={label}>3. Nombre / Descripción *<input className={input} value={f.nombre} onChange={(e) => setF({ ...f, nombre: e.target.value })} /></label>
      <div className="grid grid-cols-3 gap-4">
        <label className={label}>4. Talla *<input className={input} value={f.talla} onChange={(e) => setF({ ...f, talla: e.target.value.toUpperCase() })} /></label>
        <label className={label}>5. Color *<input className={input} value={f.color} onChange={(e) => setF({ ...f, color: e.target.value.toUpperCase() })} /></label>
        <EstiloVestido value={f.estilo} onChange={estilo => setF({ ...f, estilo })} input={input} label={label} />
        <PiezasVestido value={piezas} onChange={setPiezas} label={label} />
        <div className={`${label} col-span-3`}>Disponible para *<div className="flex gap-4 py-2 text-sm font-bold text-gray-700 normal-case tracking-normal"><label className="flex items-center gap-2"><input type="checkbox" checked={f.para_alquiler} onChange={(e) => setF({ ...f, para_alquiler: e.target.checked })} /> Alquiler</label><label className="flex items-center gap-2"><input type="checkbox" checked={f.para_venta} onChange={(e) => setF({ ...f, para_venta: e.target.checked })} /> Venta</label></div></div>
        <label className={label}>6. Precio de alquiler {f.para_alquiler ? '*' : '(opcional)'}<input type="text" inputMode="numeric" className={input} value={miles(f.precio)} onChange={(e) => setF({ ...f, precio: soloDigitos(e.target.value) })} /></label>
        <label className={label}>Precio de venta {f.para_venta ? '*' : 'sugerido'}<input type="text" inputMode="numeric" placeholder="Opcional" className={input} value={miles(f.precio_venta)} onChange={(e) => setF({ ...f, precio_venta: soloDigitos(e.target.value) })} /></label>
      </div>
      <FixList items={faltan} />
      <p className="text-[11px] text-gray-400">La sede se cambia con la lista «Sede actual» de la fila (traslado) y el estado con sus botones de siempre.</p>
      <div className="flex gap-3 justify-end"><button onClick={onClose} disabled={saving} className="px-5 py-3 rounded-xl border font-bold text-sm">Cancelar</button>
        <button onClick={() => void save()} disabled={saving || faltan.length > 0} className="px-5 py-3 rounded-xl bg-rose-500 text-white font-black text-sm disabled:opacity-50">{saving ? 'Guardando…' : 'Guardar'}</button></div>
    </div>
  </div>;
}

const PHOTO_SLOTS = [['foto_frente', 'Frente'], ['foto_espalda', 'Espalda'], ['foto_detalle', 'Detalle']] as const;
/** Resizes to max 1600 px JPEG so photos stay light. */
async function resizePhoto(file: File): Promise<Blob> {
  // Decode: image bitmap first, then the browser image element; if neither works, a JPG/PNG/WebP up to 3 MB goes as is.
  let img: CanvasImageSource & { width: number; height: number };
  try { img = await createImageBitmap(file); }
  catch {
    try {
      const url = URL.createObjectURL(file), el = new Image();
      el.src = url; await el.decode(); URL.revokeObjectURL(url); img = el;
    } catch {
      if (/^image\/(jpeg|png|webp)$/.test(file.type) && file.size <= 3 * 1024 * 1024) return file;
      throw new Error(/heic|heif/i.test(file.type + file.name) ? 'La foto está en formato HEIC (iPhone). Guárdala como JPG o tómala de nuevo en «Más compatible» y vuelve a subirla.' : 'No se pudo leer la foto. Si está en Google Drive, descárgala primero al equipo (o usa Google Drive para escritorio) y súbela en JPG o PNG.');
    }
  }
  const scale = Math.min(1, 1600 / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  return await new Promise((ok, fail) => canvas.toBlob(b => b ? ok(b) : fail(new Error('No se pudo procesar la foto.')), 'image/jpeg', 0.82));
}
/** Uploads the 400 px preview next to a photo (best effort: small views fall back to the full photo). */
async function uploadMini(path: string, blob: Blob) {
  try {
    const img = await createImageBitmap(blob), scale = Math.min(1, 400 / Math.max(img.width, img.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.width * scale); canvas.height = Math.round(img.height * scale);
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
    const mini = await new Promise<Blob | null>(ok => canvas.toBlob(ok, 'image/jpeg', 0.7));
    if (mini) await supabase.storage.from('vestidos_fotos').upload(miniPath(path), mini, { contentType: 'image/jpeg', upsert: true });
  } catch { /* the full photo is used */ }
}
/** Reference at the start of a file name: «1001 450000.jpg» → 1001; «QP8RJ1416-frente.png» → QP8RJ1416. */
/** Bulk photo upload: each file goes to the dresses whose reference starts its name, in the first free slot (front, back, detail). */
function BulkPhotos({ vestidos, sedes, clasificaciones, sedeInicial, tipoInicial, categoriaInicial, onClose }: { vestidos: Record<string, unknown>[]; sedes: { id: string; nombre: string }[]; clasificaciones: { id: number; nombre: string }[]; sedeInicial: string; tipoInicial: string; categoriaInicial: string; onClose: () => void }) {
  const [sede, setSede] = useState(sedeInicial), [tipo, setTipo] = useState(tipoInicial), [categoria, setCategoria] = useState(categoriaInicial);
  // Dresses that may receive photos: chosen sede (required), type and category.
  const inScope = (x: Record<string, unknown>) => x.sede_actual_id === sede && (!tipo || String(x.clasificacion_id) === tipo) && (!categoria || x.categoria === categoria);
  const categorias = Array.from(new Set(vestidos.filter(x => x.sede_actual_id === sede && (!tipo || String(x.clasificacion_id) === tipo)).map(x => x.categoria).filter(Boolean))).sort() as string[];
  const [log, setLog] = useState<{ archivo: string; resultado: string; ok: boolean }[]>([]), [busy, setBusy] = useState(false), [done, setDone] = useState(0), [total, setTotal] = useState(0);
  const run = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true); setLog([]); setDone(0); setTotal(files.length);
    const byCode = new Map<string, Record<string, unknown>[]>();
    if (!sede) return;
    for (const v of vestidos.filter(inScope)) { const k = String(v.codigo || '').trim().toUpperCase(); if (k) byCode.set(k, [...(byCode.get(k) || []), { ...v }]); }
    for (const file of Array.from(files)) {
      const cands = codeCandidates(file.name), code = cands.find(c => byCode.has(c)) || cands[cands.length - 1] || '', targets = byCode.get(code) || [];
      let resultado = '', ok = false;
      try {
        if (!code || !targets.length) throw new Error(`No hay vestido con la referencia «${code || file.name}».`);
        const blob = await resizePhoto(file), done: string[] = [];
        for (const v of targets) {
          const slot = PHOTO_SLOTS.find(([f]) => !v[f])?.[0];
          if (!slot) { done.push(`${v.codigo}: ya tiene 3 fotos`); continue; }
          const path = `${v.id}/${slot}-${Date.now()}.jpg`;
          const { error } = await supabase.storage.from('vestidos_fotos').upload(path, blob, { contentType: blob.type || 'image/jpeg' });
          if (error) throw error;
          await uploadMini(path, blob);
          const url = supabase.storage.from('vestidos_fotos').getPublicUrl(path).data.publicUrl;
          const patch: Record<string, string> = { [slot]: url, ...(slot === 'foto_frente' ? { imagen_url: url } : {}) };
          const { error: e2 } = await supabase.from('vestidos').update(patch).eq('id', v.id);
          if (e2) throw e2;
          Object.assign(v, patch); done.push(`${v.codigo} · ${PHOTO_SLOTS.find(([f]) => f === slot)?.[1]}`); ok = true;
        }
        resultado = done.join(' · ');
      } catch (e) { resultado = e instanceof Error ? e.message : (e as { message?: string })?.message || 'No se pudo subir.'; }
      setLog(l => [...l, { archivo: file.name, resultado, ok }]); setDone(d => d + 1);
    }
    setBusy(false);
  };
  // Google Drive: shared folder link; the server imports a few photos per call until the folder ends.
  const [carpeta, setCarpeta] = useState(''), [driveError, setDriveError] = useState('');
  type Sug = { file: { id: string; name: string; carpeta: string }; archivo: string; candidatos: { id: string; codigo: string; nombre: string | null; color: string | null; precio: number | null; puntaje: number }[]; elegido: string };
  const [sugs, setSugs] = useState<Sug[]>([]);
  const callDrive = async (payload: object) => {
    const { data: s } = await supabase.auth.getSession();
    const r = await fetch('/api/inventario/drive', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token || ''}` }, body: JSON.stringify(payload) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || 'No se pudo importar.');
    return d;
  };
  type Row = { archivo: string; tipo: string; mensaje: string; file?: Sug['file']; candidatos?: Sug['candidatos'] };
  const addRows = (rows: Row[]) => {
    setLog(l => [...l, ...rows.filter(x => x.tipo !== 'sugerencia').map(x => ({ archivo: x.archivo, resultado: (x.tipo === 'aviso' ? '⚠ ' : x.tipo === 'omitido' ? '↺ ' : '') + x.mensaje, ok: x.tipo === 'ok' || x.tipo === 'aviso' || x.tipo === 'omitido' }))]);
    const nuevas = rows.filter(x => x.tipo === 'sugerencia' && x.file && x.candidatos?.length).map(x => ({ file: x.file!, archivo: x.archivo, candidatos: x.candidatos!, elegido: x.candidatos![0].puntaje >= 75 ? x.candidatos![0].id : '' }));
    if (nuevas.length) setSugs(p => [...p, ...nuevas]);
  };
  // Approved suggestions: upload each photo to the chosen dress.
  const approve = async () => {
    const ok = sugs.filter(x => x.elegido); if (!ok.length) return;
    setBusy(true); setDriveError('');
    try {
      for (let i = 0; i < ok.length; i += 8) addRows((await callDrive({ accion: 'importar', sede, tipo, categoria, archivos: ok.slice(i, i + 8).map(x => ({ ...x.file, vestido_id: x.elegido })) })).resultados || []);
      setSugs(p => p.filter(x => !x.elegido));
    } catch (e) { setDriveError(e instanceof Error ? e.message : 'No se pudo importar.'); } finally { setBusy(false); }
  };
  const runDrive = async () => {
    setBusy(true); setLog([]); setSugs([]); setDone(0); setTotal(0); setDriveError('');
    try {
      // 1. Walk the folder and its subfolders; 2. import 8 photos per call (unclear names come back as suggestions).
      const { archivos = [] } = await callDrive({ accion: 'listar', carpeta }) as { archivos?: Sug['file'][] };
      if (!archivos.length) throw new Error('No se encontraron fotos en esa carpeta ni en sus subcarpetas. Revisa que esté compartida como «Cualquier persona con el enlace».');
      setTotal(archivos.length);
      for (let i = 0; i < archivos.length; i += 8) {
        addRows((await callDrive({ accion: 'importar', sede, tipo, categoria, archivos: archivos.slice(i, i + 8) })).resultados || []);
        setDone(Math.min(archivos.length, i + 8));
      }
    } catch (e) { setDriveError(e instanceof Error ? e.message : 'No se pudo importar.'); } finally { setBusy(false); }
  };
  // Administration: shrink photos already stored (same links).
  const [opt, setOpt] = useState('');
  const optimize = async () => {
    if (!window.confirm('¿Optimizar todas las fotos ya subidas? Se reducen a 1600 px en JPG; cada vestido conserva sus mismas fotos.')) return;
    setBusy(true); setOpt('Revisando fotos…');
    let desde: number | null = 0, n = 0, m = 0, a = 0, d = 0, err = 0;
    try {
      while (desde !== null) {
        const r = await callOptimize(desde);
        n += r.optimizadas; m += r.miniaturas || 0; a += r.antes; d += r.despues; err += r.errores.length;
        setOpt(`Revisando ${Math.min(r.total, (desde || 0) + 6)} de ${r.total} vestidos · ${n} fotos optimizadas · ${m} miniaturas · ${Math.round((a - d) / 1048576)} MB ahorrados${err ? ` · ${err} con error` : ''}`);
        desde = r.siguiente;
      }
      setOpt(o => 'Listo: ' + o.replace(/^Revisando \d+ de /, ''));
    } catch (e) { setOpt(e instanceof Error ? e.message : 'No se pudo optimizar.'); } finally { setBusy(false); }
  };
  const callOptimize = async (desde: number) => {
    const { data: s } = await supabase.auth.getSession();
    const r = await fetch('/api/inventario/optimizar', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${s.session?.access_token || ''}` }, body: JSON.stringify({ desde }) });
    const x = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(x.error || 'No se pudo optimizar.');
    return x as { optimizadas: number; miniaturas?: number; antes: number; despues: number; errores: string[]; siguiente: number | null; total: number };
  };
  const errores = log.filter(l => !l.ok || l.resultado.startsWith('⚠'));
  const exportErrors = () => { const t = '\uFEFFArchivo;Detalle\n' + errores.map(l => `"${l.archivo.replace(/"/g, '""')}";"${l.resultado.replace(/"/g, '""')}"`).join('\n'); const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([t], { type: 'text/csv;charset=utf-8' })); a.download = 'fotos-por-corregir.csv'; a.click(); URL.revokeObjectURL(a.href); };
  const okCount = log.filter(l => l.ok).length;
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => !busy && onClose()}>
      <div className="bg-white rounded-3xl p-6 w-full max-w-2xl max-h-[90vh] overflow-y-auto space-y-4" onClick={e => e.stopPropagation()}>
        <h3 className="text-xl font-black text-gray-900">Carga masiva de fotos</h3>
        <p className="text-sm text-gray-600">Elige varias fotos a la vez. Cada archivo debe empezar con la referencia del vestido (por ejemplo <b>1001 450000.jpg</b>). Se guarda en el primer espacio libre: frente, espalda y detalle. Si la referencia está en varias sedes, la foto va a todas. Puedes traerlas directo de una carpeta de Google Drive o elegirlas del equipo.</p>
        <div className="grid sm:grid-cols-3 gap-2">
          <label className="text-xs font-black text-gray-900">Sede *<select value={sede} disabled={busy} onChange={e => { setSede(e.target.value); setCategoria(''); }} className="mt-1 block w-full px-3 py-2 border border-gray-200 rounded-xl text-sm font-bold">
            <option value="">Elige la sede…</option>{sedes.map(x => <option key={x.id} value={x.id}>{x.nombre}</option>)}</select></label>
          <label className="text-xs font-black text-gray-900">Tipo<select value={tipo} disabled={busy} onChange={e => { setTipo(e.target.value); setCategoria(''); }} className="mt-1 block w-full px-3 py-2 border border-gray-200 rounded-xl text-sm font-bold">
            <option value="">Todos</option>{clasificaciones.map(x => <option key={x.id} value={String(x.id)}>{x.nombre}</option>)}</select></label>
          <label className="text-xs font-black text-gray-900">Categoría<select value={categoria} disabled={busy} onChange={e => setCategoria(e.target.value)} className="mt-1 block w-full px-3 py-2 border border-gray-200 rounded-xl text-sm font-bold">
            <option value="">Todas</option>{categorias.map(x => <option key={x} value={x}>{x}</option>)}</select></label>
        </div>
        <p className="text-xs text-gray-500">Las fotos solo van a vestidos de esa sede{tipo ? ', ese tipo' : ''}{categoria ? ' y esa categoría' : ''}: nunca se cruzan entre sedes. {sede ? `${vestidos.filter(inScope).length} vestidos en el filtro.` : ''}</p>
        <div className="rounded-2xl border border-gray-100 bg-gray-50 p-4 space-y-2">
          <p className="text-sm font-black text-gray-900">Desde Google Drive</p>
          <p className="text-xs text-gray-600">Comparte la carpeta como «Cualquier persona con el enlace» (lector) y pega aquí el link. El sistema revisa referencia y precio de cada archivo y te dice cuáles corregir. Puedes repetirla: las fotos ya cargadas no se duplican.</p>
          <div className="flex flex-wrap gap-2"><input value={carpeta} onChange={e => setCarpeta(e.target.value)} placeholder="https://drive.google.com/drive/folders/…" className="flex-1 min-w-[220px] px-3 py-2 border border-gray-200 rounded-xl text-sm" />
            <button type="button" disabled={busy || !carpeta.trim() || !sede} onClick={() => void runDrive()} className="px-4 py-2 rounded-xl bg-rose-500 text-white text-xs font-black uppercase disabled:opacity-50">Importar de Drive</button></div>
          {driveError && <p role="alert" className="text-xs font-bold text-rose-700">{driveError}</p>}
        </div>
        <p className="text-sm font-black text-gray-900">O desde este equipo</p>
        <label className={`inline-flex items-center gap-2 px-5 py-3 rounded-xl text-xs font-black uppercase cursor-pointer ${busy || !sede ? 'bg-gray-200 text-gray-400' : 'bg-rose-500 text-white hover:bg-rose-600'}`}>
          <Plus className="w-4 h-4" /> Elegir fotos del equipo
          <input type="file" accept="image/*" multiple disabled={busy || !sede} onChange={e => void run(e.target.files)} className="hidden" />
        </label>
        {total > 0 && <p className="font-bold text-gray-800">{busy ? `Revisando ${done} de ${total}…` : `Listo: ${log.filter(l => l.ok && !l.resultado.startsWith('↺')).length} subidas ahora · ${log.filter(l => l.resultado.startsWith('↺')).length} ya estaban · ${sugs.length} por aprobar · ${log.filter(l => !l.ok).length} por corregir (de ${total}).`}</p>}
        {sugs.length > 0 && <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 space-y-2">
          <p className="text-sm font-black text-amber-900">Por aprobar ({sugs.length}): el nombre no coincide exacto con la referencia</p>
          <p className="text-xs text-amber-800">Te proponemos el vestido más probable (mismos números iniciales, precio y color). Revisa, cambia si hace falta y aprueba.</p>
          <ul className="space-y-2 text-xs">{sugs.map((x, i) => <li key={x.file.id} className="flex flex-wrap items-center gap-2">
            <span className="font-bold text-gray-800 min-w-[200px] flex-1">{x.archivo}</span>
            <select value={x.elegido} onChange={e => setSugs(p => p.map((y, j) => j === i ? { ...y, elegido: e.target.value } : y))} className="px-2 py-1 border border-amber-200 rounded-lg bg-white max-w-full">
              <option value="">No subir</option>
              {x.candidatos.map(c => <option key={c.id} value={c.id}>{c.puntaje}% · {c.codigo} · {c.nombre || ''} · {c.color || ''} · {c.precio ? '$' + Number(c.precio).toLocaleString('es-CO') : 'sin precio'}</option>)}
            </select></li>)}</ul>
          <button type="button" disabled={busy || !sugs.some(x => x.elegido)} onClick={() => void approve()} className="px-4 py-2 rounded-xl bg-amber-500 text-white text-xs font-black uppercase disabled:opacity-50">Aprobar y subir ({sugs.filter(x => x.elegido).length})</button>
        </div>}
        {!busy && errores.length > 0 && <button type="button" onClick={exportErrors} className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-black uppercase">Descargar lista por corregir ({errores.length})</button>}
        <ul className="text-xs space-y-1">{log.map((l, i) => <li key={i} className={l.ok ? 'text-emerald-700' : 'text-rose-700'}><b>{l.archivo}</b> → {l.resultado}</li>)}</ul>
        <div className="rounded-2xl border border-gray-100 p-3 space-y-2">
          <p className="text-xs text-gray-600"><b>Optimizar fotos ya subidas</b> (solo Administración): reduce a 1600 px en JPG las fotos pesadas y crea miniaturas livianas para las vistas pequeñas; los vestidos conservan sus mismas fotos.</p>
          <button type="button" disabled={busy} onClick={() => void optimize()} className="px-4 py-2 rounded-xl border border-gray-200 text-xs font-black uppercase">Optimizar fotos y crear miniaturas</button>
          {opt && <p className="text-xs font-bold text-gray-800">{opt}</p>}
        </div>
        <button type="button" disabled={busy} onClick={onClose} className="px-5 py-3 rounded-xl bg-gray-900 text-white text-xs font-black uppercase">Cerrar</button>
      </div>
    </div>
  );
}
/** Catalog step 2: three photos per dress (front, back, detail); the front one is the list image. */
function DressPhotos({ dress, canEdit, onSaved }: { dress: Record<string, unknown>; canEdit: boolean; onSaved: (patch: Record<string, string>) => void }) {
  const [busy, setBusy] = useState('');
  const upload = async (field: string, file?: File) => {
    if (!file) return;
    setBusy(field);
    try {
      const path = `${dress.id}/${field}-${Date.now()}.jpg`;
      const blob = await resizePhoto(file);
      const { error } = await supabase.storage.from('vestidos_fotos').upload(path, blob, { contentType: blob.type || 'image/jpeg' });
      if (error) throw error;
      await uploadMini(path, blob);
      const url = supabase.storage.from('vestidos_fotos').getPublicUrl(path).data.publicUrl;
      const patch: Record<string, string> = { [field]: url, ...(field === 'foto_frente' ? { imagen_url: url } : {}) };
      const { error: e2 } = await supabase.from('vestidos').update(patch).eq('id', dress.id);
      if (e2) throw e2;
      onSaved(patch); toast.success('Foto guardada');
    } catch (e) { toast.error(e instanceof Error ? e.message : (e as { message?: string })?.message || 'No se pudo subir la foto.'); } finally { setBusy(''); }
  };
  return (
    <div className="grid grid-cols-3 gap-3 mb-8">
      {PHOTO_SLOTS.map(([field, label]) => (
        <label key={field} className={`relative block aspect-[3/4] rounded-2xl border-2 border-dashed border-gray-200 bg-white overflow-hidden ${canEdit ? 'cursor-pointer hover:border-rose-300' : ''}`}>
          {dress[field] ? <img src={String(dress[field])} alt={label} className="w-full h-full object-cover" /> : <span className="absolute inset-0 flex items-center justify-center text-xs font-black text-gray-400 uppercase">{busy === field ? 'Subiendo…' : canEdit ? `Subir ${label}` : 'Sin foto'}</span>}
          <span className="absolute bottom-0 inset-x-0 bg-black/50 text-white text-[10px] font-black uppercase tracking-widest text-center py-1">{busy === field ? 'Subiendo…' : label}</span>
          {canEdit && <input type="file" accept="image/*" className="hidden" disabled={!!busy} onChange={e => void upload(field, e.target.files?.[0])} />}
        </label>
      ))}
    </div>
  );
}

/** Complete-record warning in the dossier; administration can authorize a temporary exception to contract it anyway. */
function FichaExcepcion({ dress, isAdmin }: { dress: Record<string, unknown>; isAdmin: boolean }) {
  const faltan = fichaFaltantes(dress);
  const [excepcion, setExcepcion] = useState<{ id: string; vence: string | null }>({ id: '', vence: null });
  const vence = excepcion.id === String(dress.id) ? excepcion.vence : null;
  const setVence = (v: string | null) => setExcepcion({ id: String(dress.id), vence: v });
  const [motivo, setMotivo] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let vivo = true;
    const id = String(dress.id);
    if (faltan.length) void supabase.from('vestido_excepciones_ficha').select('vence').eq('vestido_id', id).gt('vence', new Date().toISOString()).order('vence', { ascending: false }).limit(1).then(({ data }) => { if (vivo) setExcepcion({ id, vence: data?.[0]?.vence || null }); });
    return () => { vivo = false; };
  }, [dress.id, faltan.length]);
  if (!faltan.length) return null;
  const autorizar = async () => {
    if (motivo.trim().length < 5) { toast.error('Escribe el motivo de la excepción (mínimo 5 letras).'); return; }
    setBusy(true);
    const hasta = new Date(Date.now() + EXCEPCION_DIAS * 86400000).toISOString();
    const { error } = await supabase.from('vestido_excepciones_ficha').insert({ vestido_id: dress.id, motivo: motivo.trim(), vence: hasta });
    setBusy(false);
    if (error) { toast.error(`No se pudo autorizar: ${error.message}`); return; }
    setVence(hasta); setMotivo(''); toast.success(`Excepción autorizada por ${EXCEPCION_DIAS} días.`);
  };
  return <div className="mb-6 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
    <b>Ficha incompleta: falta {faltan.join(', ')}.</b> {fichaBloquea() ? 'No se puede incluir en contratos nuevos hasta completarla.' : `Desde el ${plazoTexto()} no se podrá incluir en contratos nuevos.`}
    {vence && <div className="mt-2 font-bold text-emerald-700">Excepción de administración activa hasta el {new Date(vence).toLocaleDateString('es-CO')}.</div>}
    {isAdmin && !vence && <div className="mt-3 flex flex-col sm:flex-row gap-2">
      <input value={motivo} onChange={e => setMotivo(e.target.value)} maxLength={300} placeholder="Motivo de la excepción (ej.: contrato urgente, fotos en camino)" className="flex-1 rounded-xl border border-amber-200 bg-white px-3 py-2" />
      <button type="button" disabled={busy} onClick={() => void autorizar()} className="rounded-xl bg-amber-600 px-4 py-2 text-xs font-black uppercase text-white disabled:opacity-50">{busy ? 'Guardando…' : `Autorizar ${EXCEPCION_DIAS} días`}</button>
    </div>}
  </div>;
}
