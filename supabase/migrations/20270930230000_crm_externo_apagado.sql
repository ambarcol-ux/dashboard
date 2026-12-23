-- El CRM externo (script de Google → Cal.com) ya no se usa (orden del dueño 23/12/2026): nunca recogió un evento.
-- Se dejan de encolar avisos y los pendientes quedan omitidos. Reversible: ALTER TABLE ... ENABLE TRIGGER.
alter table public.primeras_citas disable trigger encolar_evento_crm_primera_cita;
alter table public.primeras_citas disable trigger actualizar_evento_crm_creacion;
update public.primeras_citas_eventos_crm set estado='omitido',respuesta='CRM externo fuera de uso (23/12/2026).',updated_at=now() where estado in ('pendiente','error');
