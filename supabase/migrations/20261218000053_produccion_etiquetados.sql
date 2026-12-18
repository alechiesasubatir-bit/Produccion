-- ProdControl · 053 — etiquetado como orden propia: tabla etiquetados y la entidad en las tablas compartidas.
-- La escritura va solo por RPC (security definer); el panel/encargada solo leen.

create table produccion.etiquetados (
  id              uuid primary key default gen_random_uuid(),
  origen_entidad  text not null check (origen_entidad in ('envasado', 'fraccionado')),
  origen_id       uuid not null,
  etiqueta_id     uuid not null references produccion.etiquetas(id),
  presentacion_id uuid references produccion.presentaciones(id),
  cantidad        int  not null check (cantidad > 0),
  estado          text not null default 'cola' check (estado in ('cola', 'activo', 'pausado', 'finalizado', 'cancelado')),
  operaria_id     uuid references produccion.operarias(empleado_id),
  inicio          timestamptz,
  fin             timestamptz,
  creado_por      uuid default auth.uid() references auth.users(id) on delete set null,
  created_at      timestamptz not null default now()
);
create index etiquetados_origen_idx on produccion.etiquetados (origen_entidad, origen_id);

alter table produccion.etiquetados enable row level security;
create policy etiquetados_leer on produccion.etiquetados for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_encargada()));
grant select on produccion.etiquetados to authenticated;

alter publication supabase_realtime add table produccion.etiquetados;

create trigger etiquetados_eventos after insert or update on produccion.etiquetados
  for each row execute function produccion._registrar_evento('etiquetado');

-- 'etiquetado' como entidad en las tablas compartidas
alter table produccion.participaciones drop constraint participaciones_entidad_check;
alter table produccion.participaciones add constraint participaciones_entidad_check
  check (entidad in ('fabricacion', 'envasado', 'fraccionado', 'etiquetado'));
alter table produccion.eventos drop constraint eventos_entidad_check;
alter table produccion.eventos add constraint eventos_entidad_check
  check (entidad in ('fabricacion', 'envasado', 'fraccionado', 'etiquetado'));
alter table produccion.alertas drop constraint alertas_entidad_check;
alter table produccion.alertas add constraint alertas_entidad_check
  check (entidad in ('fabricacion', 'envasado', 'fraccionado', 'etiquetado'));
alter table produccion.asignaciones drop constraint asignaciones_entidad_check;
alter table produccion.asignaciones add constraint asignaciones_entidad_check
  check (entidad in ('envasado', 'fraccionado', 'etiquetado'));
alter table produccion.pausa_general_ordenes drop constraint pausa_general_ordenes_entidad_check;
alter table produccion.pausa_general_ordenes add constraint pausa_general_ordenes_entidad_check
  check (entidad in ('fabricacion', 'envasado', 'fraccionado', 'etiquetado'));
