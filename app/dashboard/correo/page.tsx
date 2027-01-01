'use client';
import {useEffect,useState} from 'react';
import {useRouter} from 'next/navigation';
import {Mail} from 'lucide-react';
import SupplierShell,{type ShellProfile} from '@/components/suppliers/SupplierShell';
import styles from '@/app/dashboard/caja/caja.module.css';
import {MailAutomations,MailCampaigns,MailFunnel,MailRules} from '@/components/MailMarketing';
import {WhatsappCampaigns} from '@/components/WhatsappCampaigns';

/** Marketing › Correo: automations, WhatsApp campaigns, manual sends by segment, frequency rules and funnel. Promotions have their own page (/dashboard/promociones). */
export default function MailPage(){
 return <SupplierShell activePage="correo" crumb="Ventas y CRM / Correo" title="Correo" icon={<Mail/>}
  description="Automatizaciones, campañas y envíos a personas con autorización comercial. Se envían por la conexión de Configuración › Integraciones.">
  {profile=><MailTabs profile={profile}/>}
 </SupplierShell>;
}

const TABS=[['campanas','WhatsApp'],['automatizaciones','Correo · automáticos'],['envios','Correo · envíos'],['reglas','Correo · reglas'],['embudo','Embudo']] as const;
function MailTabs({profile}:{profile:ShellProfile}){
 const admin=profile.rol==='admin';
 const router=useRouter();
 const [tab,setTab]=useState<(typeof TABS)[number][0]>('campanas');
 // ?tab= from the Marketing menu. Old links to ?tab=promociones (and non-admin staff, who only had promotions here) go to the Promociones page.
 useEffect(()=>{const t=new URLSearchParams(window.location.search).get('tab');if(t==='promociones'||!admin){router.replace('/dashboard/promociones');return;}const k=TABS.find(([x])=>x===t)?.[0];if(k)setTimeout(()=>setTab(k),0);},[admin,router]);
 return <>
  {admin&&<div className={styles.toolbar} style={{marginBottom:12}}>{TABS.map(([k,l])=><button key={k} type="button" className={tab===k?styles.primary:undefined} onClick={()=>setTab(k)}>{l}</button>)}</div>}
  {admin&&<section className={styles.card}>
   {tab==='automatizaciones'&&<MailAutomations canEdit={admin}/>}
   {tab==='campanas'&&<WhatsappCampaigns/>}
   {tab==='envios'&&<MailCampaigns canEdit={admin}/>}
   {tab==='reglas'&&<MailRules canEdit={admin}/>}
   {tab==='embudo'&&<MailFunnel/>}
  </section>}
 </>;
}
