-- ProdControl · 052 — la etiqueta de cada pallet va a Drive: PRODUCCION COMPROBANTES / ETIQUETAS / <AAAA-MM-DD>.
-- Al declarar un pallet se agrega a drive_envios `etiqueta:<pallet>` (clase etiqueta, carpeta ETIQUETAS) con la
-- subcarpeta del día en que se declaró (hora de Montevideo). Si el admin corrige las unidades, se vuelve a marcar
-- (version + 1) y la subida reemplaza el mismo archivo. El Apps Script crea ETIQUETAS y la carpeta del día si no
-- existen. Solo de ahora en adelante: los pallets anteriores no se suben.

alter table produccion.drive_envios drop constraint drive_envios_clase_check;
alter table produccion.drive_envios add constraint drive_envios_clase_check
  check (clase in ('original', 'final', 'etiqueta'));
alter table produccion.drive_envios drop constraint drive_envios_carpeta_check;
alter table produccion.drive_envios add constraint drive_envios_carpeta_check
  check (carpeta in ('FABRICACION', 'ENVASADO', 'FRACCIONADO', 'TERMINADAS', 'ETIQUETAS'));
alter table produccion.drive_envios
  add column pallet_id  uuid references produccion.pallets on delete cascade,
  add column subcarpeta text check (subcarpeta ~ '^\d{4}-\d{2}-\d{2}$');
alter table produccion.drive_envios add constraint drive_envios_etiqueta_check
  check ((clase = 'etiqueta') = (pallet_id is not null and subcarpeta is not null and carpeta = 'ETIQUETAS'));

-- Nombre: como nombreEtiqueta() del panel (Etiqueta-Pallet-<lote>-N<numero>.pdf).
create function produccion._drive_etiqueta() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_lote text;
begin
  if tg_op = 'INSERT' then
    -- el mismo lote que imprime la etiqueta (datosEtiqueta: lote_doc ?? lote)
    select coalesce(h.lote_doc, h.lote) into v_lote
    from produccion.v_historial h where h.entidad = new.entidad and h.id = new.entidad_id;
    insert into produccion.drive_envios (clave, clase, carpeta, entidad, entidad_id, pallet_id, subcarpeta, nombre)
    values ('etiqueta:' || new.id, 'etiqueta', 'ETIQUETAS', new.entidad, new.entidad_id, new.id,
      to_char(new.declarado_at at time zone 'America/Montevideo', 'YYYY-MM-DD'),
      produccion._drive_nombre(array['Etiqueta', 'Pallet', coalesce(nullif(btrim(v_lote), ''), 'sin-lote'), 'N' || new.numero]))
    on conflict (clave) do nothing;
  elsif new.unidades is distinct from old.unidades then
    update produccion.drive_envios set pendiente = true, version = version + 1, intentos = 0, proximo_intento = now()
    where clave = 'etiqueta:' || new.id;
  end if;
  return null;
end $$;
revoke execute on function produccion._drive_etiqueta() from public, anon, authenticated;
create trigger drive_etiqueta after insert or update of unidades on produccion.pallets
  for each row execute function produccion._drive_etiqueta();

-- drive_tomar devuelve también el pallet y la subcarpeta.
create or replace function produccion.drive_tomar() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r produccion.drive_envios;
begin
  if not produccion.drive_puede() then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  select * into r from produccion.drive_envios e
  where e.pendiente and coalesce(e.tomado_hasta, '-infinity') < now() and e.proximo_intento <= now()
  order by e.created_at, e.id
  limit 1
  for update skip locked;
  if not found then
    return jsonb_build_object('ok', true, 'envio', null);
  end if;
  update produccion.drive_envios set tomado_hasta = now() + interval '5 minutes' where id = r.id;
  return jsonb_build_object('ok', true, 'envio', jsonb_build_object(
    'id', r.id, 'clase', r.clase, 'carpeta', r.carpeta, 'documento_id', r.documento_id, 'entidad', r.entidad,
    'entidad_id', r.entidad_id, 'nombre', r.nombre, 'drive_id', r.drive_id, 'version', r.version,
    'pallet_id', r.pallet_id, 'subcarpeta', r.subcarpeta));
end $$;
