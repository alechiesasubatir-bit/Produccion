-- ProdControl · 034 — Comprobante de Producción y tanque limpio.
-- · El PDF original de cada orden creada desde PDF se guarda (bucket privado `comprobantes`) y queda
--   registrado en `documentos`; cada orden apunta a su documento y a su lugar en él (documento_bloque:
--   índice en el orden de lectura del PDF). El comprobante se arma en el navegador al abrirlo.
-- · Verificación de tanque limpio obligatoria para iniciar una fabricación (TANQUE_SIN_VERIFICAR).
-- Secciones: 1. documentos · 2. vínculos y tanque limpio · 3. storage · 4. verificar_tanque_limpio
--            5. accion() · 6. RPC de alta · 7. v_historial

-- 1. documentos -------------------------------------------------------------------------------------
create table produccion.documentos (
  id         uuid primary key default gen_random_uuid(),
  tipo       text not null check (tipo in ('formula', 'envasado')),
  lote       text,
  fecha      date,
  ruta       text not null,
  subido_por uuid default auth.uid(),
  created_at timestamptz not null default now()
);
alter table produccion.documentos enable row level security;
create policy documentos_leer on produccion.documentos for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_encargada()));
create policy documentos_crear on produccion.documentos for insert to authenticated
  with check ((select produccion.es_panel()));
grant select, insert on produccion.documentos to authenticated;

-- 2. vínculos y tanque limpio ------------------------------------------------------------------------
alter table produccion.fabricaciones
  add column documento_id uuid references produccion.documentos,
  add column documento_bloque int,
  add column tanque_limpio_por uuid references core.funcionarios,
  add column tanque_limpio_at timestamptz;
alter table produccion.envasados
  add column documento_id uuid references produccion.documentos,
  add column documento_bloque int;
alter table produccion.fraccionados
  add column documento_id uuid references produccion.documentos,
  add column documento_bloque int;
grant select (documento_id, documento_bloque, tanque_limpio_por, tanque_limpio_at) on produccion.fabricaciones to authenticated;
grant select (documento_id, documento_bloque) on produccion.envasados to authenticated;
grant select (documento_id, documento_bloque) on produccion.fraccionados to authenticated;

-- 3. storage: originales privados (panel sube; panel y encargada leen; la tablet no) ---------------
insert into storage.buckets (id, name, public) values ('comprobantes', 'comprobantes', false)
on conflict (id) do nothing;
create policy comprobantes_leer on storage.objects for select to authenticated
  using (bucket_id = 'comprobantes' and ((select produccion.es_panel()) or (select produccion.es_encargada())));
create policy comprobantes_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'comprobantes' and (select produccion.es_panel()));

-- 4. verificar_tanque_limpio: la fabricante confirma que el tanque está limpio (solo en cola) ---------
create function produccion.verificar_tanque_limpio(p_fab uuid, p_empleado uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_estado text;
begin
  if not (produccion.es_panel() or produccion.es_planta()) then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  select f.estado into v_estado from produccion.fabricaciones f where f.id = p_fab for update;
  if not found then
    return jsonb_build_object('ok', false, 'codigo', 'NO_ENCONTRADO', 'detalle', null);
  end if;
  if v_estado <> 'cola' then
    return jsonb_build_object('ok', false, 'codigo', 'TRANSICION_INVALIDA',
      'detalle', format('está en estado %s', replace(v_estado, '_', ' ')));
  end if;
  if not exists (
    select 1 from produccion.operarias o join core.funcionarios f on f.id = o.empleado_id
    where o.empleado_id = p_empleado and o.activo and f.estado <> 'baja'
  ) then
    return jsonb_build_object('ok', false, 'codigo', 'OPERARIA_INACTIVA', 'detalle', null);
  end if;
  if exists (select 1 from produccion.operarias o where o.empleado_id = p_empleado and o.rol <> 'fabricante') then
    return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
  end if;
  update produccion.fabricaciones set tanque_limpio_por = p_empleado, tanque_limpio_at = now() where id = p_fab;
  return jsonb_build_object('ok', true);
end;
$$;
revoke execute on function produccion.verificar_tanque_limpio(uuid, uuid) from public, anon;
grant execute on function produccion.verificar_tanque_limpio(uuid, uuid) to authenticated;

-- Reemplaza cada ancla por su texto en la definición vigente; exige una sola aparición de cada una.
create or replace function pg_temp._parchar(p_fn regprocedure, p_pares text[]) returns void
language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  i     int;
begin
  for i in 1 .. array_length(p_pares, 1) by 2 loop
    if (length(v_def) - length(replace(v_def, p_pares[i], ''))) / length(p_pares[i]) <> 1 then
      raise exception '034: ancla % de % no encontrada una sola vez', (i + 1) / 2, p_fn;
    end if;
    v_def := replace(v_def, p_pares[i], p_pares[i + 1]);
  end loop;
  execute v_def;
end;
$$;

-- 5. accion(): sin tanque limpio verificado, una fabricación no se inicia ----------------------------
select pg_temp._parchar('produccion.accion(text, uuid, text, uuid, text, jsonb, uuid)'::regprocedure, array[
  E'    -- 5a. (031) Una fabricación no se inicia sin fabricante\n',
  E'    -- (034) Una fabricación no se inicia sin verificar que el tanque está limpio\n'
  || E'    if p_entidad = ''fabricacion'' and p_accion = ''iniciar''\n'
  || E'       and (select f.tanque_limpio_at from produccion.fabricaciones f where f.id = p_id) is null then\n'
  || E'      raise exception using errcode = ''PC001'', message = ''TANQUE_SIN_VERIFICAR'';\n'
  || E'    end if;\n\n'
  || E'    -- 5a. (031) Una fabricación no se inicia sin fabricante\n'
]);

-- 6. RPC de alta: guardan documento y bloque -----------------------------------------------------------
select pg_temp._parchar('produccion.crear_fabricacion_formula(jsonb, jsonb)'::regprocedure, array[
  E'operaria_id, prioritaria)',
  E'operaria_id, prioritaria, documento_id, documento_bloque)',
  E'      coalesce((p_fab->>''prioritaria'')::boolean, false)\n',
  E'      coalesce((p_fab->>''prioritaria'')::boolean, false),\n'
  || E'      nullif(p_fab->>''documento_id'', '''')::uuid, nullif(p_fab->>''documento_bloque'', '''')::int\n'
]);
select pg_temp._parchar('produccion.crear_envasado_documento(jsonb, jsonb)'::regprocedure, array[
  E'descripcion, litros_granel, etiqueta_id)',
  E'descripcion, litros_granel, etiqueta_id, documento_id, documento_bloque)',
  E'nullif(trim(p_env->>''descripcion''), ''''), v_litros, v_etiq)',
  E'nullif(trim(p_env->>''descripcion''), ''''), v_litros, v_etiq,\n'
  || E'            nullif(p_env->>''documento_id'', '''')::uuid, nullif(p_env->>''documento_bloque'', '''')::int)'
]);
select pg_temp._parchar('produccion.crear_fraccionado_documento(jsonb, jsonb)'::regprocedure, array[
  E'                                         etiqueta_id)',
  E'                                         etiqueta_id, documento_id, documento_bloque)',
  E'nullif(trim(p_frac->>''codigo''), ''''), v_etiq)',
  E'nullif(trim(p_frac->>''codigo''), ''''), v_etiq,\n'
  || E'            nullif(p_frac->>''documento_id'', '''')::uuid, nullif(p_frac->>''documento_bloque'', '''')::int)'
]);

-- 7. v_historial: documento, bloque y tanque limpio al final -------------------------------------------
do $mig$
declare
  d     text := rtrim(pg_get_viewdef('produccion.v_historial'::regclass), E'; \n');
  pares text[] := array[
    E'    p.tipo AS producto_tipo\n   FROM ((((produccion.fabricaciones f\n',
    E'    p.tipo AS producto_tipo,\n    f.documento_id,\n    f.documento_bloque,\n'
    || E'    ( SELECT fu.nombre FROM core.funcionarios fu WHERE fu.id = f.tanque_limpio_por) AS tanque_limpio_nombre,\n'
    || E'    f.tanque_limpio_at\n   FROM ((((produccion.fabricaciones f\n',
    E'    p.tipo AS producto_tipo\n   FROM (((((((produccion.envasados v\n',
    E'    p.tipo AS producto_tipo,\n    v.documento_id,\n    v.documento_bloque,\n'
    || E'    NULL::text AS tanque_limpio_nombre,\n    NULL::timestamp with time zone AS tanque_limpio_at\n'
    || E'   FROM (((((((produccion.envasados v\n',
    E'    p.tipo AS producto_tipo\n   FROM ((((produccion.fraccionados x\n',
    E'    p.tipo AS producto_tipo,\n    x.documento_id,\n    x.documento_bloque,\n'
    || E'    NULL::text AS tanque_limpio_nombre,\n    NULL::timestamp with time zone AS tanque_limpio_at\n'
    || E'   FROM ((((produccion.fraccionados x\n'
  ];
  i int;
begin
  for i in 1 .. array_length(pares, 1) by 2 loop
    if (length(d) - length(replace(d, pares[i], ''))) / length(pares[i]) <> 1 then
      raise exception '034: ancla % de v_historial no encontrada una sola vez', (i + 1) / 2;
    end if;
    d := replace(d, pares[i], pares[i + 1]);
  end loop;
  execute 'create or replace view produccion.v_historial with (security_invoker = true) as ' || d;
end
$mig$;
