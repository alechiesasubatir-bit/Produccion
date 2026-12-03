-- ProdControl · 026 — roles de planta: fabricantes, operarias y encargadas.
-- Secciones: 1. Roles (persona, usuario encargada, lectura, registra_empleado)
--            2. accion() por rol y p_registra (cargar_consumible, pausa_general, arranque_general)
--
-- Lectura de la encargada (solo SELECT; no recibe insert/update/delete en ninguna tabla):
--   16 políticas de select ya incluían es_planta(): participaciones, productos, presentaciones, tanques,
--   operarias, fabricaciones, envasados, fraccionados, alertas, eventos, etiquetas, fabricacion_mp,
--   controles, consumibles, pausas_generales, mp_sin_lote → se suma `or es_encargada()`.
--   Además pausa_general_ordenes era solo es_panel() y se amplía: Flujo/Planta muestran qué órdenes
--   frenó una Pausa General. Las vistas son security_invoker y heredan.

-- 1. Roles ---------------------------------------------------------------------------------------
alter table produccion.operarias
  add column rol text not null default 'operaria'
  constraint operarias_rol_ck check (rol in ('fabricante', 'operaria', 'encargada'));
grant select (rol), insert (rol), update (rol) on produccion.operarias to authenticated;

alter table produccion.eventos add column registra_empleado uuid references core.funcionarios (id);

create or replace function produccion.es_encargada() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.perfiles p
    where p.id = auth.uid() and p.activo and p.rol_produccion = 'encargada'
  );
$$;
revoke execute on function produccion.es_encargada() from public, anon;
grant execute on function produccion.es_encargada() to authenticated;

alter table public.perfiles drop constraint perfiles_rol_produccion_ck;
alter table public.perfiles add constraint perfiles_rol_produccion_ck
  check (rol_produccion in ('panel', 'planta', 'encargada'));

create or replace function produccion.set_rol_usuario(p_usuario uuid, p_rol text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not produccion.es_panel() then
    raise exception using errcode = '42501', message = 'NO_AUTORIZADO';
  end if;
  if p_usuario = auth.uid() then
    raise exception using errcode = '42501', message = 'NO_PROPIO_ROL', detail = 'No podés cambiar tu propio rol.';
  end if;
  if p_rol is not null and p_rol not in ('panel', 'planta', 'encargada') then
    raise exception using errcode = '22023', message = 'ROL_INVALIDO';
  end if;
  update public.perfiles set rol_produccion = p_rol where id = p_usuario;
  if not found then
    raise exception using errcode = 'P0002', message = 'NO_ENCONTRADO';
  end if;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['participaciones','productos','presentaciones','tanques','operarias','fabricaciones',
    'envasados','fraccionados','alertas','eventos','etiquetas','fabricacion_mp','controles','consumibles',
    'pausas_generales','mp_sin_lote']
  loop
    execute format('drop policy %I on produccion.%I', t || '_leer', t);
    execute format($p$create policy %I on produccion.%I for select to authenticated using (
      (select produccion.es_panel()) or (select produccion.es_planta()) or (select produccion.es_encargada()))$p$,
      t || '_leer', t);
  end loop;
end $$;
drop policy pausa_general_ordenes_leer on produccion.pausa_general_ordenes;
create policy pausa_general_ordenes_leer on produccion.pausa_general_ordenes for select to authenticated
  using ((select produccion.es_panel()) or (select produccion.es_encargada()));

create or replace view produccion.v_operarias with (security_invoker = true) as
  select o.empleado_id, f.nombre, f.foto_url, o.categoria, o.color_avatar, o.activo, o.rol
  from produccion.operarias o
  join core.funcionarios f on f.id = o.empleado_id
  where o.activo and f.estado <> 'baja';

-- 2. accion() por rol y p_registra -------------------------------------------------------------
-- Se parchean las definiciones vigentes (accion() viene de 025, cargar_consumible de 018,
-- pausa_general/arranque_general de 018, set_vencimiento_orden de 023) como en 022: cada ancla tiene que aparecer las veces dichas.
-- accion() y cargar_consumible cambian de firma (p_registra al final): drop + create + grants.
-- Nadie más las llama desde SQL (pausa_general/arranque_general solo las nombran en comentarios).
create function pg_temp.r026(p_def text, p_ancla text, p_nuevo text, p_veces int default 1) returns text
language plpgsql as $$
begin
  -- anclas de varias líneas: con core.autocrlf el archivo puede llegar con CRLF; la definición usa LF
  p_ancla := replace(p_ancla, E'\r', '');
  p_nuevo := replace(p_nuevo, E'\r', '');
  if (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla) <> p_veces then
    raise exception '026: ancla encontrada % veces (se esperaban %): %',
      (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla), p_veces, p_ancla;
  end if;
  return replace(p_def, p_ancla, p_nuevo);
end;
$$;

do $mig$
declare
  v_def text;
begin
  -- 2a. accion()
  v_def := pg_get_functiondef('produccion.accion(text, uuid, text, uuid, text, jsonb)'::regprocedure);
  v_def := pg_temp.r026(v_def, $a$p_cantidades jsonb DEFAULT NULL::jsonb)$a$,
                               $a$p_cantidades jsonb DEFAULT NULL::jsonb, p_registra uuid DEFAULT NULL::uuid)$a$);
  v_def := pg_temp.r026(v_def, $a$  v_planta    boolean := produccion.es_planta();
$a$, $a$  v_planta    boolean := produccion.es_planta();
  v_enc       boolean := produccion.es_encargada();
$a$);
  v_def := pg_temp.r026(v_def, $a$  if not (v_panel or v_planta) then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
$a$, $a$  if not (v_panel or v_planta or v_enc) then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  -- 1a. Rol por pantalla (026)
  -- Encargada: acciona por una operaria (p_empleado_id) y firma ella (p_registra, encargada activa);
  -- solo envasado/fraccionado y sin cancelar. Los demás no registran por otra: p_registra se ignora.
  if v_enc and not v_panel then
    if p_registra is null or not exists (
      select 1 from produccion.operarias o
      join core.funcionarios f on f.id = o.empleado_id
      where o.empleado_id = p_registra and o.rol = 'encargada' and o.activo and f.estado <> 'baja'
    ) then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
    if p_entidad not in ('envasado', 'fraccionado') or p_accion = 'cancelar' then
      return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
    end if;
    if p_empleado_id is null then
      return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
    end if;
  else
    p_registra := null;
  end if;
  -- Tablet: solo fabricación; iniciar/sumarse solo fabricantes. Pausar, salir o finalizar lo ya
  -- tomado no mira el rol (una fabricante que pasó a operaria termina lo suyo).
  if v_planta and not v_panel then
    if p_entidad <> 'fabricacion' then
      return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
    end if;
    if p_accion in ('iniciar', 'sumarse') and exists (
      select 1 from produccion.operarias o where o.empleado_id = p_empleado_id and o.rol <> 'fabricante'
    ) then
      return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
    end if;
  end if;
  -- Todas las pantallas (panel incluido): a un envasado/fraccionado entran solo operarias
  if p_entidad in ('envasado', 'fraccionado') and p_accion in ('iniciar', 'sumarse') and exists (
    select 1 from produccion.operarias o where o.empleado_id = p_empleado_id and o.rol <> 'operaria'
  ) then
    return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
  end if;
$a$);
  -- eventos: registra_empleado = quien firma por la operaria (solo la encargada)
  v_def := pg_temp.r026(v_def,
    $a$insert into produccion.eventos (entidad, entidad_id, accion, empleado_id, usuario_id, dispositivo, datos)$a$,
    $a$insert into produccion.eventos (registra_empleado, entidad, entidad_id, accion, empleado_id, usuario_id, dispositivo, datos)$a$,
    3);
  v_def := pg_temp.r026(v_def, $a$values (p_entidad, p_id, 'editar',$a$, $a$values (p_registra, p_entidad, p_id, 'editar',$a$);
  v_def := pg_temp.r026(v_def, $a$values (p_entidad, p_id, p_accion,$a$, $a$values (p_registra, p_entidad, p_id, p_accion,$a$);
  v_def := pg_temp.r026(v_def, $a$values ('fabricacion', v_fab.id, 'finalizar',$a$,
                               $a$values (p_registra, 'fabricacion', v_fab.id, 'finalizar',$a$);
  -- OPERARIA_OCUPADA: una operaria está en una sola orden activa entre envasados Y fraccionados
  -- (antes solo envasado contra envasado). Misma semántica: los pausados no bloquean; legado sin
  -- participaciones abiertas = la asignada (operaria_1/_2 o operaria_id). Fabricaciones, exentas.
  v_def := pg_temp.r026(v_def,
    $a$if p_entidad = 'envasado' and p_accion in ('iniciar', 'sumarse', 'reanudar') then$a$,
    $a$if p_entidad in ('envasado', 'fraccionado') and p_accion in ('iniciar', 'sumarse', 'reanudar') then$a$);
  v_def := pg_temp.r026(v_def,
    $a$where p_accion = 'reanudar' and pa.entidad = 'envasado' and pa.entidad_id = p_id and pa.hasta is null$a$,
    $a$where p_accion = 'reanudar' and pa.entidad = p_entidad and pa.entidad_id = p_id and pa.hasta is null$a$);
  v_def := pg_temp.r026(v_def, $a$        limit 1;
        if found then
          raise exception using errcode = 'PC001', message = 'OPERARIA_OCUPADA', detail = v_det;
$a$, $a$        limit 1;
        if not found then
          select concat_ws(' ', coalesce(pr.nombre, x.descripcion, x.tipo), pe.nombre) into v_det
          from produccion.fraccionados x
          left join produccion.productos pr on pr.id = x.producto_id
          left join produccion.presentaciones pe on pe.id = x.presentacion_id
          where x.id <> p_id and x.estado = 'activo'
            and (
              exists (
                select 1 from produccion.participaciones pa
                where pa.entidad = 'fraccionado' and pa.entidad_id = x.id and pa.empleado_id = v_emp and pa.hasta is null)
              or (v_emp = x.operaria_id and not exists (
                select 1 from produccion.participaciones pa
                where pa.entidad = 'fraccionado' and pa.entidad_id = x.id and pa.hasta is null))
            )
          limit 1;
        end if;
        if found then
          raise exception using errcode = 'PC001', message = 'OPERARIA_OCUPADA', detail = v_det;
$a$);
  drop function produccion.accion(text, uuid, text, uuid, text, jsonb);
  execute v_def;

  -- 2b. cargar_consumible(): la encargada carga por la operaria (firma con p_registra)
  v_def := pg_get_functiondef('produccion.cargar_consumible(uuid, text, uuid)'::regprocedure);
  v_def := pg_temp.r026(v_def, $a$p_empleado_id uuid DEFAULT NULL::uuid)$a$,
                               $a$p_empleado_id uuid DEFAULT NULL::uuid, p_registra uuid DEFAULT NULL::uuid)$a$);
  v_def := pg_temp.r026(v_def, $a$  v_planta boolean := produccion.es_planta();
$a$, $a$  v_planta boolean := produccion.es_planta();
  v_enc    boolean := produccion.es_encargada();
$a$);
  v_def := pg_temp.r026(v_def, $a$  if not (v_panel or v_planta) then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
$a$, $a$  if not (v_panel or v_planta or v_enc) then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
  -- 1a. Encargada (026): firma con p_registra, una encargada activa
  if v_enc and not v_panel and (p_registra is null or not exists (
    select 1 from produccion.operarias o
    join core.funcionarios f on f.id = o.empleado_id
    where o.empleado_id = p_registra and o.rol = 'encargada' and o.activo and f.estado <> 'baja'
  )) then
    return jsonb_build_object('ok', false, 'codigo', 'NO_AUTORIZADO', 'detalle', null);
  end if;
$a$);
  -- la tablet de planta solo fabrica: los consumibles (de envasado/fraccionado) no son suyos
  v_def := pg_temp.r026(v_def, $a$  if v_c.entidad = 'envasado' then
$a$, $a$  if v_planta and not v_panel and v_c.entidad in ('envasado', 'fraccionado') then
    return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
  end if;
  if v_c.entidad = 'envasado' then
$a$);
  drop function produccion.cargar_consumible(uuid, text, uuid);
  execute v_def;

  -- 2d. set_vencimiento_orden() (de 023): la tablet de planta solo fabrica (misma firma: create or replace)
  v_def := pg_get_functiondef('produccion.set_vencimiento_orden(text, uuid, date, uuid)'::regprocedure);
  execute pg_temp.r026(v_def, $a$    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
$a$, $a$    return jsonb_build_object('ok', false, 'codigo', 'DATOS_INVALIDOS', 'detalle', null);
  end if;
  if v_planta and not v_panel and p_entidad <> 'fabricacion' then
    return jsonb_build_object('ok', false, 'codigo', 'ROL_NO_PERMITIDO', 'detalle', null);
  end if;
$a$);

  -- 2c. pausa_general()/arranque_general(): también la encargada
  v_def := pg_get_functiondef('produccion.pausa_general(jsonb)'::regprocedure);
  execute pg_temp.r026(v_def, $a$  if not produccion.es_panel() then$a$,
                              $a$  if not (produccion.es_panel() or produccion.es_encargada()) then$a$);
  v_def := pg_get_functiondef('produccion.arranque_general(jsonb)'::regprocedure);
  v_def := pg_temp.r026(v_def, $a$  if not produccion.es_panel() then$a$,
                               $a$  if not (produccion.es_panel() or produccion.es_encargada()) then$a$);
  -- arranque_general(): la misma regla de OPERARIA_OCUPADA que accion() (envasados y fraccionados)
  v_def := pg_temp.r026(v_def, $a$      if v_o.entidad = 'envasado' then
        v_ops_env := v_ops_env || v_o.empleados || array(
          select pa.empleado_id from produccion.participaciones pa
          where pa.entidad = 'envasado' and pa.entidad_id = v_o.entidad_id and pa.hasta is null);$a$,
    $a$      if v_o.entidad in ('envasado', 'fraccionado') then
        v_ops_env := v_ops_env || v_o.empleados || array(
          select pa.empleado_id from produccion.participaciones pa
          where pa.entidad = v_o.entidad and pa.entidad_id = v_o.entidad_id and pa.hasta is null);$a$);
  v_def := pg_temp.r026(v_def, $a$      if v_o.entidad = 'envasado' then
        for v_emp in$a$, $a$      if v_o.entidad in ('envasado', 'fraccionado') then
        for v_emp in$a$);
  v_def := pg_temp.r026(v_def, $a$            where pa.entidad = 'envasado' and pa.entidad_id = v_o.entidad_id and pa.hasta is null
          ) x$a$, $a$            where pa.entidad = v_o.entidad and pa.entidad_id = v_o.entidad_id and pa.hasta is null
          ) x$a$);
  execute pg_temp.r026(v_def, $a$          limit 1;
          if found then
            raise exception using errcode = 'PC001', message = 'OPERARIA_OCUPADA', detail = v_det;
$a$, $a$          limit 1;
          if not found then
            select concat_ws(' ', coalesce(pr.nombre, x.descripcion, x.tipo), pe.nombre) into v_det
            from produccion.fraccionados x
            left join produccion.productos pr on pr.id = x.producto_id
            left join produccion.presentaciones pe on pe.id = x.presentacion_id
            where x.id <> v_o.entidad_id and x.estado = 'activo'
              and (
                exists (
                  select 1 from produccion.participaciones pa
                  where pa.entidad = 'fraccionado' and pa.entidad_id = x.id and pa.empleado_id = v_emp and pa.hasta is null)
                or (v_emp = x.operaria_id and not exists (
                  select 1 from produccion.participaciones pa
                  where pa.entidad = 'fraccionado' and pa.entidad_id = x.id and pa.hasta is null))
              )
            limit 1;
          end if;
          if found then
            raise exception using errcode = 'PC001', message = 'OPERARIA_OCUPADA', detail = v_det;
$a$);
end
$mig$;
drop function pg_temp.r026(text, text, text, int);

revoke execute on function produccion.accion(text, uuid, text, uuid, text, jsonb, uuid) from public, anon;
grant execute on function produccion.accion(text, uuid, text, uuid, text, jsonb, uuid) to authenticated;
revoke execute on function produccion.cargar_consumible(uuid, text, uuid, uuid) from public, anon;
grant execute on function produccion.cargar_consumible(uuid, text, uuid, uuid) to authenticated;

-- 3. Aviso sin_operaria al instante e historial con quién registró -------------------------------
-- Los envasados/fraccionados que entran a cola sin operarias avisan en el momento (no a la próxima
-- pasada de revisar_alertas), y la fabricación que pasa a para_envasar sin envasados también.
-- Un envasado avisa sin_operaria solo cuando su fabricación ya terminó (para_envasar): antes no hay
-- nada que envasar. Sin fabricación (granel sin tanque) no avisa. Los fraccionados avisan en cola.
-- El trigger corre con los permisos de quien escribe, por eso la función es security definer.
alter table produccion.alertas drop constraint alertas_tipo_check;
alter table produccion.alertas add constraint alertas_tipo_check
  check (tipo in ('exceso_9h', 'desvio_estandar', 'pausa_larga', 'falta_envasado', 'sin_control', 'sin_operaria'));

-- Con una Pausa General abierta no crea alertas (como revisar_alertas: las crea el barrido tras el
-- Arranque); borrar las resueltas sí.
create function produccion._avisos_asignacion(p_entidad text, p_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_texto text;
  v_fab   uuid;
  v_pausa boolean := (produccion._pausa_general_abierta()).id is not null;
begin
  if p_entidad = 'envasado' then
    delete from produccion.alertas where tipo = 'sin_operaria' and entidad = 'envasado' and entidad_id = p_id;
    -- su sin_operaria (si la fabricación está en para_envasar y él en cola) la crea la rama de la
    -- fabricación, que además ve si todavía falta cargar el envasado. Sin fabricación: sin aviso.
    select fabricacion_id into v_fab from produccion.envasados where id = p_id;
    if v_fab is not null then
      perform produccion._avisos_asignacion('fabricacion', v_fab);
    end if;
  elsif p_entidad = 'fraccionado' then
    delete from produccion.alertas where tipo = 'sin_operaria' and entidad = 'fraccionado' and entidad_id = p_id;
    select format('Fraccionado de %s %s en cola: asigná operarias.', coalesce(p.nombre, x.descripcion), pe.nombre)
      into v_texto
    from produccion.fraccionados x
    left join produccion.productos p on p.id = x.producto_id
    left join produccion.presentaciones pe on pe.id = x.presentacion_id
    where x.id = p_id and x.estado = 'cola';
    if v_texto is not null and not v_pausa then
      insert into produccion.alertas (tipo, entidad, entidad_id, texto)
      values ('sin_operaria', 'fraccionado', p_id, v_texto)
      on conflict (tipo, entidad_id) do nothing;
    end if;
  elsif p_entidad = 'fabricacion' then
    delete from produccion.alertas where tipo = 'falta_envasado' and entidad = 'fabricacion' and entidad_id = p_id;
    insert into produccion.alertas (tipo, entidad, entidad_id, texto)
    select 'falta_envasado', 'fabricacion', f.id,
           format('Falta cargar el envasado de %s — tanque %s, listo para envasar.', p.nombre, t.codigo)
    from produccion.fabricaciones f
    join produccion.productos p on p.id = f.producto_id
    join produccion.tanques t on t.id = f.tanque_id
    where not v_pausa and f.id = p_id and f.estado = 'para_envasar'
      and not exists (select 1 from produccion.envasados v where v.fabricacion_id = f.id)
    on conflict (tipo, entidad_id) do nothing;
    -- sin_operaria de sus envasados: solo con la fabricación terminada (para_envasar). Las que ya
    -- están se conservan (no se borran y recrean: leída/pospuesta siguen igual).
    delete from produccion.alertas a
    where a.tipo = 'sin_operaria' and a.entidad = 'envasado'
      and a.entidad_id in (select v.id from produccion.envasados v where v.fabricacion_id = p_id)
      and not exists (select 1 from produccion.fabricaciones f where f.id = p_id and f.estado = 'para_envasar');
    insert into produccion.alertas (tipo, entidad, entidad_id, texto)
    select 'sin_operaria', 'envasado', v.id,
           case when t.codigo is null
             then format('Envasado de %s %s en cola: asigná operarias.', p.nombre, pe.nombre)
             else format('Envasado de %s %s (%s) en cola: asigná operarias.', p.nombre, pe.nombre, t.codigo) end
    from produccion.envasados v
    join produccion.fabricaciones f on f.id = v.fabricacion_id
    join produccion.productos p on p.id = f.producto_id
    left join produccion.tanques t on t.id = f.tanque_id
    join produccion.presentaciones pe on pe.id = v.presentacion_id
    where not v_pausa and f.id = p_id and f.estado = 'para_envasar' and v.estado = 'cola'
    on conflict (tipo, entidad_id) do nothing;
  end if;
end;
$$;
revoke execute on function produccion._avisos_asignacion(text, uuid) from public, anon, authenticated;

create function produccion._trg_avisos_asignacion() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform produccion._avisos_asignacion(tg_argv[0], new.id);
  -- un envasado que cambia de tanque: la fabricación que deja puede quedar sin envasados
  -- (ifs anidados: old.fabricacion_id solo existe en envasados)
  if tg_op = 'UPDATE' and tg_argv[0] = 'envasado' then
    if old.fabricacion_id is not null and old.fabricacion_id is distinct from new.fabricacion_id then
      perform produccion._avisos_asignacion('fabricacion', old.fabricacion_id);
    end if;
  end if;
  return null;
end;
$$;
revoke execute on function produccion._trg_avisos_asignacion() from public, anon, authenticated;

-- En UPDATE solo si cambió lo que importa: un update que no cambia el estado (ni el tanque del
-- envasado) no borra y recrea la alerta (eso la volvería no leída y repetiría el sonido).
-- WHEN con old.* no vale en INSERT: un trigger para el alta y otro para el cambio.
create trigger avisos_asignacion_alta after insert on produccion.fabricaciones
  for each row execute function produccion._trg_avisos_asignacion('fabricacion');
create trigger avisos_asignacion after update of estado on produccion.fabricaciones
  for each row when (old.estado is distinct from new.estado)
  execute function produccion._trg_avisos_asignacion('fabricacion');
create trigger avisos_asignacion_alta after insert on produccion.envasados
  for each row execute function produccion._trg_avisos_asignacion('envasado');
create trigger avisos_asignacion after update of estado, fabricacion_id on produccion.envasados
  for each row when (old.estado is distinct from new.estado or old.fabricacion_id is distinct from new.fabricacion_id)
  execute function produccion._trg_avisos_asignacion('envasado');
create trigger avisos_asignacion_alta after insert on produccion.fraccionados
  for each row execute function produccion._trg_avisos_asignacion('fraccionado');
create trigger avisos_asignacion after update of estado on produccion.fraccionados
  for each row when (old.estado is distinct from new.estado)
  execute function produccion._trg_avisos_asignacion('fraccionado');

create function pg_temp.r026(p_def text, p_ancla text, p_nuevo text, p_veces int default 1) returns text
language plpgsql as $$
begin
  p_ancla := replace(p_ancla, E'\r', '');
  p_nuevo := replace(p_nuevo, E'\r', '');
  if (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla) <> p_veces then
    raise exception '026: ancla encontrada % veces (se esperaban %): %',
      (length(p_def) - length(replace(p_def, p_ancla, ''))) / length(p_ancla), p_veces, p_ancla;
  end if;
  return replace(p_def, p_ancla, p_nuevo);
end;
$$;

do $mig$
declare
  v_def text;
begin
  -- 3a. revisar_alertas(): barrido de respaldo de sin_operaria
  v_def := pg_get_functiondef('produccion.revisar_alertas()'::regprocedure);
  v_def := pg_temp.r026(v_def, $a$where f.id = a.entidad_id and f.estado = 'en_control'));$a$,
$a$where f.id = a.entidad_id and f.estado = 'en_control'))
     or (a.tipo = 'sin_operaria' and not exists (
           select 1 from produccion.envasados v
           join produccion.fabricaciones f on f.id = v.fabricacion_id
           where a.entidad = 'envasado' and v.id = a.entidad_id and v.estado = 'cola' and f.estado = 'para_envasar'
           union all
           select 1 from produccion.fraccionados x
           where a.entidad = 'fraccionado' and x.id = a.entidad_id and x.estado = 'cola'));$a$);
  v_def := pg_temp.r026(v_def, $a$  -- Fabricación esperando el control hace más de 1 h (desde el último «finalizar»)$a$,
$a$  -- Envasados y fraccionados en cola: nadie los tomó todavía (el trigger avisos_asignacion los avisa al
  -- instante; esto es el respaldo). Envasados: solo con la fabricación terminada (para_envasar).
  insert into produccion.alertas (tipo, entidad, entidad_id, texto)
  select 'sin_operaria', 'envasado', v.id,
         case when t.codigo is null
           then format('Envasado de %s %s en cola: asigná operarias.', p.nombre, pe.nombre)
           else format('Envasado de %s %s (%s) en cola: asigná operarias.', p.nombre, pe.nombre, t.codigo) end
  from produccion.envasados v
  join produccion.fabricaciones f on f.id = v.fabricacion_id
  join produccion.productos p on p.id = f.producto_id
  left join produccion.tanques t on t.id = f.tanque_id
  join produccion.presentaciones pe on pe.id = v.presentacion_id
  where v.estado = 'cola' and f.estado = 'para_envasar'
  on conflict (tipo, entidad_id) do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  insert into produccion.alertas (tipo, entidad, entidad_id, texto)
  select 'sin_operaria', 'fraccionado', x.id,
         format('Fraccionado de %s %s en cola: asigná operarias.', coalesce(p.nombre, x.descripcion), pe.nombre)
  from produccion.fraccionados x
  left join produccion.productos p on p.id = x.producto_id
  left join produccion.presentaciones pe on pe.id = x.presentacion_id
  where x.estado = 'cola'
  on conflict (tipo, entidad_id) do nothing;
  get diagnostics v_n = row_count;
  v_total := v_total + v_n;

  -- Fabricación esperando el control hace más de 1 h (desde el último «finalizar»)$a$);
  execute v_def;

  -- 3b. v_historial: quién registró (primer evento con registra_empleado), al final
  v_def := pg_get_viewdef('produccion.v_historial'::regclass);
  v_def := rtrim(v_def, E'; \n');
  v_def := pg_temp.r026(v_def, E'    f.origen\n   FROM ((((produccion.fabricaciones f',
    E'    f.origen,\n' || $r$    ( select fu.nombre from produccion.eventos e join core.funcionarios fu on fu.id = e.registra_empleado
       where e.entidad = 'fabricacion' and e.entidad_id = f.id order by e.at limit 1) as registro$r$
    || E'\n   FROM ((((produccion.fabricaciones f');
  v_def := pg_temp.r026(v_def, E'    NULL::text AS origen\n   FROM (((((((produccion.envasados v',
    E'    NULL::text AS origen,\n' || $r$    ( select fu.nombre from produccion.eventos e join core.funcionarios fu on fu.id = e.registra_empleado
       where e.entidad = 'envasado' and e.entidad_id = v.id order by e.at limit 1) as registro$r$
    || E'\n   FROM (((((((produccion.envasados v');
  v_def := pg_temp.r026(v_def, E'    NULL::text AS origen\n   FROM ((((produccion.fraccionados x',
    E'    NULL::text AS origen,\n' || $r$    ( select fu.nombre from produccion.eventos e join core.funcionarios fu on fu.id = e.registra_empleado
       where e.entidad = 'fraccionado' and e.entidad_id = x.id order by e.at limit 1) as registro$r$
    || E'\n   FROM ((((produccion.fraccionados x');
  -- create or replace view sin with(...) deja la vista sin opciones: hay que repetir security_invoker
  execute 'create or replace view produccion.v_historial with (security_invoker = true) as ' || v_def;
end
$mig$;
drop function pg_temp.r026(text, text, text, int);
