-- ProdControl · 032 — qué se declara y en qué unidad.
-- · Envasado y fraccionado se declaran en UNIDADES ('u'): «fraccioné 500 Cloro Shock 3,5 kg».
-- · Fabricación sigue midiéndose por la orden (litros, o kg en polvos) y nadie declara al finalizar;
--   pero la fabricante que la DEJA a medias (sale por un motivo o se pasa a otra) declara cuánto
--   fabricó, en L o kg.
-- Lo declarado antes en L/kg queda como está.
-- Secciones: 1. participaciones.unidad · 2. accion() · 3. pausa_general() · 4. corregir_cantidad()

-- 1. 'u' es una unidad válida -------------------------------------------------------------------
alter table produccion.participaciones drop constraint participaciones_unidad_check;
alter table produccion.participaciones
  add constraint participaciones_unidad_check check (unidad = any (array['L', 'kg', 'u']));

-- Reemplaza `ancla` por `nuevo` en la definición vigente de la función; exige una sola aparición.
create or replace function pg_temp._parchar(p_fn regprocedure, p_pares text[]) returns void
language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  i     int;
begin
  for i in 1 .. array_length(p_pares, 1) by 2 loop
    if (length(v_def) - length(replace(v_def, p_pares[i], ''))) / length(p_pares[i]) <> 1 then
      raise exception '032: ancla % de % no encontrada una sola vez', (i + 1) / 2, p_fn;
    end if;
    v_def := replace(v_def, p_pares[i], p_pares[i + 1]);
  end loop;
  execute v_def;
end;
$$;

-- 2. accion(): la fabricante que sale declara L/kg; envasado y fraccionado declaran en u -----------
select pg_temp._parchar('produccion.accion(text, uuid, text, uuid, text, jsonb, uuid)'::regprocedure, array[
  E'        if p_entidad <> ''fabricacion'' and p_accion <> ''cancelar'' then\n',
  E'        -- (032) y la fabricante que deja la fabricación a medias declara cuánto fabricó\n'
  || E'        if (p_entidad <> ''fabricacion'' and p_accion <> ''cancelar'')\n'
  || E'           or (p_entidad = ''fabricacion'' and p_accion = ''salir'') then\n',
  E'                or coalesce(v_item->>''unidad'', '''') not in (''L'', ''kg'') then',
  E'                or coalesce(v_item->>''unidad'', '''') <> all (case when p_entidad = ''fabricacion''\n'
  || E'                     then array[''L'', ''kg''] else array[''u''] end) then'
]);

-- 3. pausa_general(): las cantidades son de envasado/fraccionado → en u ---------------------------
select pg_temp._parchar('produccion.pausa_general(jsonb)'::regprocedure, array[
  E'             or coalesce(v_item->>''unidad'', '''') not in (''L'', ''kg'') then',
  E'             or coalesce(v_item->>''unidad'', '''') <> ''u'' then'
]);

-- 4. corregir_cantidad(): acepta u; sin unidad, envasado/fraccionado corrigen en u -----------------
select pg_temp._parchar('produccion.corregir_cantidad(uuid, numeric, text)'::regprocedure, array[
  E'(p_unidad is not null and p_unidad not in (''L'', ''kg''))',
  E'(p_unidad is not null and p_unidad not in (''L'', ''kg'', ''u''))',
  E'    v_uni := case when v_tipo = ''polvo'' then ''kg'' else ''L'' end;',
  E'    v_uni := case when v_p.entidad <> ''fabricacion'' then ''u'' when v_tipo = ''polvo'' then ''kg'' else ''L'' end;'
]);
