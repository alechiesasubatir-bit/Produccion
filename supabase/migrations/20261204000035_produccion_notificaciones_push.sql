-- ProdControl · 035 — Notificaciones push (app instalable).
-- · push_suscripciones: un registro por dispositivo que aceptó el permiso (usuarios panel/admin y encargada).
-- · Triggers que avisan: alerta nueva, Pausa General / Arranque, orden terminada (finalizar) y liberada (aprobar).
-- · El envío lo hace la Edge Function `enviar-push` (Web Push con VAPID). La base la llama con pg_net,
--   que es asíncrono: si la función falla, la acción de la planta sigue igual (el aviso se pierde).
-- · La función se protege con una clave compartida guardada en la Vault (produccion_push_clave);
--   la función la valida llamando a push_destinos(), que solo puede ejecutar service_role.
-- Secciones: 1. pg_net y clave · 2. tabla · 3. RPC del front · 4. RPC de la función · 5. envío · 6. triggers

-- 1. pg_net y clave ----------------------------------------------------------------------------------
create extension if not exists pg_net;

select vault.create_secret(replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''), 'produccion_push_clave',
  'Clave compartida entre la base y la Edge Function enviar-push (035)')
where not exists (select 1 from vault.secrets where name = 'produccion_push_clave');

create function produccion._push_clave() returns text
language sql stable security definer set search_path = '' as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'produccion_push_clave'
$$;
revoke execute on function produccion._push_clave() from public, anon, authenticated;

-- 2. tabla -------------------------------------------------------------------------------------------
create table produccion.push_suscripciones (
  endpoint    text primary key,
  usuario_id  uuid not null default auth.uid() references auth.users on delete cascade,
  p256dh      text not null,
  auth        text not null,
  dispositivo text,
  creada      timestamptz not null default now(),
  actualizada timestamptz not null default now()
);
create index push_suscripciones_usuario_idx on produccion.push_suscripciones (usuario_id);
alter table produccion.push_suscripciones enable row level security;
-- Cada usuario ve las suyas; las altas y bajas van por RPC.
create policy push_suscripciones_leer on produccion.push_suscripciones for select to authenticated
  using (usuario_id = (select auth.uid()));
grant select on produccion.push_suscripciones to authenticated;
grant usage on schema produccion to service_role;
grant select, delete on produccion.push_suscripciones to service_role;

-- 3. RPC del front -----------------------------------------------------------------------------------
-- Guarda (o reasigna al usuario actual) este dispositivo. Solo panel/admin y encargada reciben avisos.
create function produccion.guardar_suscripcion(p_endpoint text, p_p256dh text, p_auth text, p_dispositivo text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (produccion.es_panel() or produccion.es_encargada()) then
    raise exception 'SIN_PERMISO' using errcode = '42501';
  end if;
  if coalesce(p_endpoint, '') !~ '^https://' or coalesce(p_p256dh, '') = '' or coalesce(p_auth, '') = '' then
    raise exception 'SUSCRIPCION_INVALIDA' using errcode = '22023';
  end if;
  insert into produccion.push_suscripciones (endpoint, usuario_id, p256dh, auth, dispositivo)
  values (p_endpoint, auth.uid(), p_p256dh, p_auth, left(p_dispositivo, 300))
  on conflict (endpoint) do update
    set usuario_id = excluded.usuario_id, p256dh = excluded.p256dh, auth = excluded.auth,
        dispositivo = excluded.dispositivo, actualizada = now();
end $$;

create function produccion.quitar_suscripcion(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from produccion.push_suscripciones where endpoint = p_endpoint and usuario_id = auth.uid();
$$;

revoke execute on function produccion.guardar_suscripcion(text, text, text, text) from public, anon;
revoke execute on function produccion.quitar_suscripcion(text) from public, anon;
grant execute on function produccion.guardar_suscripcion(text, text, text, text) to authenticated;
grant execute on function produccion.quitar_suscripcion(text) to authenticated;

-- 4. RPC de la función -------------------------------------------------------------------------------
-- Con la clave correcta devuelve los dispositivos de los usuarios que hoy pueden recibir avisos
-- (perfil activo con panel/admin o encargada); con otra clave, null.
create function produccion.push_destinos(p_clave text)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if p_clave is null or p_clave is distinct from produccion._push_clave() then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('endpoint', s.endpoint, 'p256dh', s.p256dh, 'auth', s.auth))
    from produccion.push_suscripciones s
    join public.perfiles p on p.id = s.usuario_id
    where p.activo and (p.rol = 'admin' or p.rol_produccion in ('panel', 'encargada'))
  ), '[]'::jsonb);
end $$;
revoke execute on function produccion.push_destinos(text) from public, anon, authenticated;
grant execute on function produccion.push_destinos(text) to service_role;

-- 5. envío -------------------------------------------------------------------------------------------
-- Encola el POST a la función. Nunca corta la transacción que lo dispara.
create function produccion._push(p_titulo text, p_cuerpo text, p_tag text default null, p_url text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform net.http_post(
    url := 'https://iyqufnmpjkyfzspujwyf.supabase.co/functions/v1/enviar-push',
    body := jsonb_build_object('titulo', p_titulo, 'cuerpo', p_cuerpo, 'tag', p_tag, 'url', p_url),
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-clave', produccion._push_clave()),
    timeout_milliseconds := 10000
  );
exception when others then
  raise warning 'push no enviado: %', sqlerrm;
end $$;
revoke execute on function produccion._push(text, text, text, text) from public, anon, authenticated;

-- Nombre legible de una orden: «Producto · lote X» (envasado/fraccionado: su descripción del PDF).
create function produccion._push_orden(p_entidad text, p_id uuid) returns text
language sql stable security definer set search_path = '' as $$
  select concat_ws(' · ', nullif(nombre, ''), case when lote is not null and lote <> '' then 'lote ' || lote end)
  from (
    select pr.nombre, f.lote from produccion.fabricaciones f left join produccion.productos pr on pr.id = f.producto_id
    where p_entidad = 'fabricacion' and f.id = p_id
    union all
    select coalesce(nullif(e.descripcion, ''), pr.nombre, pe.nombre), e.lote
    from produccion.envasados e
    left join produccion.fabricaciones f on f.id = e.fabricacion_id
    left join produccion.productos pr on pr.id = f.producto_id
    left join produccion.presentaciones pe on pe.id = e.presentacion_id
    where p_entidad = 'envasado' and e.id = p_id
    union all
    select coalesce(nullif(x.descripcion, ''), pr.nombre), x.lote
    from produccion.fraccionados x left join produccion.productos pr on pr.id = x.producto_id
    where p_entidad = 'fraccionado' and x.id = p_id
  ) o
  limit 1
$$;
revoke execute on function produccion._push_orden(text, uuid) from public, anon, authenticated;

-- 6. triggers ----------------------------------------------------------------------------------------
create function produccion._push_alerta() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform produccion._push(
    case new.tipo
      when 'exceso_9h' then 'Más de 9 horas'
      when 'desvio_estandar' then 'Desvío del estándar'
      when 'pausa_larga' then 'Pausa larga'
      when 'falta_envasado' then 'Falta envasado'
      when 'sin_operaria' then 'Sin operaria'
      when 'sin_control' then 'Sin liberación'
      else 'Alerta'
    end,
    new.texto, 'alerta-' || new.id, 'alertas');
  return null;
end $$;
create trigger push_alerta after insert on produccion.alertas
  for each row execute function produccion._push_alerta();

create function produccion._push_pausa_general() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform produccion._push('Pausa General', 'Se pausó toda la planta.', 'pausa-general', null);
  elsif old.fin is null and new.fin is not null then
    perform produccion._push('Arranque', 'La planta volvió a arrancar.', 'pausa-general', null);
  end if;
  return null;
end $$;
create trigger push_pausa_general after insert or update of fin on produccion.pausas_generales
  for each row execute function produccion._push_pausa_general();

create function produccion._push_evento() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_orden text := coalesce(produccion._push_orden(new.entidad, new.entidad_id), '');
begin
  if new.accion = 'finalizar' then
    perform produccion._push(
      case new.entidad
        when 'fabricacion' then 'Fabricación terminada'
        when 'envasado' then 'Envasado terminado'
        else 'Fraccionado terminado'
      end,
      ltrim(v_orden || case when new.entidad = 'fabricacion' then ' — pasa a liberación.' else '' end, ' —'),
      'orden-' || new.entidad_id, null);
  elsif new.accion = 'aprobar' then
    perform produccion._push('Liberada', v_orden, 'orden-' || new.entidad_id, null);
  end if;
  return null;
end $$;
create trigger push_evento after insert on produccion.eventos
  for each row when (new.accion in ('finalizar', 'aprobar'))
  execute function produccion._push_evento();
