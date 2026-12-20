'use client';
import {Tag} from 'lucide-react';
import SupplierShell from '@/components/suppliers/SupplierShell';
import {Promotions} from '@/components/Promotions';

/** Marketing › Promociones: active and past promotions; administration creates and edits them. Same permission as Correo. */
export default function PromocionesPage(){
 return <SupplierShell activePage="promociones" crumb="Marketing / Promociones" title="Promociones" icon={<Tag/>}
  description="Descuentos y beneficios vigentes por sede y tipo de vestido. La IA de WhatsApp y el catálogo usan estas mismas promociones.">
  {profile=><Promotions profile={profile}/>}
 </SupplierShell>;
}
