-- ProdControl · 045 — lo declarado distinto del PDF exige sobrante o merma que cubra la diferencia
-- Un envasado o fraccionado no se finaliza si lo que declararon las operarias (en litros/kg) no
-- coincide con la cantidad del PDF y la diferencia no está cargada: si se envasó de más, el sobrante
-- tiene que cubrir al menos el exceso; si de menos, la merma al menos la falta. Se compara en
-- litros/kg con el contenido de cada artículo, así un sobrante en presentaciones más chicas cuenta.
-- Sin datos para medir (orden sin cantidad o sin contenido, alguna operaria sin cantidad declarada,
-- un renglón de un artículo sin contenido) no se controla.

-- 1. La diferencia sin declarar de una orden: null si no hay o no se puede medir --------------------
create function produccion._diferencia_sin_declarar(p_entidad text, p_id uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_plan      numeric;
  v_contenido numeric;
  v_declarado numeric;
  v_dif       numeric;
  v_tipo      text;
  v_cubierto  numeric;
  v_falta     numeric;
  v_pres      text;
begin
  if p_entidad = 'envasado' then
    select e.cantidad, coalesce(a.contenido, p.litros_equiv), coalesce(a.presentacion, p.nombre) into v_plan, v_contenido, v_pres
    from produccion.envasados e
    left join produccion.articulos a on a.codigo = e.codigo
    left join produccion.presentaciones p on p.id = e.presentacion_id
    where e.id = p_id;
  elsif p_entidad = 'fraccionado' then
    select f.cantidad, coalesce(a.contenido, p.litros_equiv), coalesce(a.presentacion, p.nombre) into v_plan, v_contenido, v_pres
    from produccion.fraccionados f
    left join produccion.articulos a on a.codigo = f.codigo
    left join produccion.presentaciones p on p.id = f.presentacion_id
    where f.id = p_id;
  else
    return null;
  end if;
  if v_plan is null or v_plan <= 0 or v_contenido is null or v_contenido <= 0 then
    return null;
  end if;

  -- lo declarado: todas las participaciones con cantidad; si alguna no la tiene, no se puede medir
  if not exists (select 1 from produccion.participaciones pa where pa.entidad = p_entidad and pa.entidad_id = p_id)
     or exists (select 1 from produccion.participaciones pa where pa.entidad = p_entidad and pa.entidad_id = p_id
                and coalesce(pa.cantidad_corregida, pa.cantidad) is null) then
    return null;
  end if;
  select sum(case when pa.unidad in ('L', 'kg') then coalesce(pa.cantidad_corregida, pa.cantidad)
                  else coalesce(pa.cantidad_corregida, pa.cantidad) * v_contenido end)
  into v_declarado
  from produccion.participaciones pa where pa.entidad = p_entidad and pa.entidad_id = p_id;

  v_dif := v_declarado - v_plan * v_contenido;
  if abs(v_dif) < 0.001 then
    return null;
  end if;
  v_tipo := case when v_dif > 0 then 'sobrante' else 'merma' end;

  -- lo cargado de ese tipo, en litros; un renglón de un artículo sin contenido no se puede medir
  if exists (select 1 from produccion.sobrantes_mermas s left join produccion.articulos a on a.codigo = s.articulo_codigo
             where s.entidad = p_entidad and s.entidad_id = p_id and s.tipo = v_tipo
               and coalesce(a.contenido, 0) <= 0) then
    return null;
  end if;
  select coalesce(sum(s.unidades * a.contenido), 0) into v_cubierto
  from produccion.sobrantes_mermas s join produccion.articulos a on a.codigo = s.articulo_codigo
  where s.entidad = p_entidad and s.entidad_id = p_id and s.tipo = v_tipo;

  v_falta := abs(v_dif) - v_cubierto;
  if v_falta < 0.001 then
    return null;
  end if;
  -- «litros» es litros o kilos según la presentación («1/2 Kg», «500 g» → kg)
  return jsonb_build_object('tipo', v_tipo, 'litros', trim_scale(round(v_falta, 3)),
    'unidad', case when v_pres ~* '[0-9/.,\s](kgs?|k|grs?|g)\M' then 'kg' else 'L' end);
end $$;

revoke all on function produccion._diferencia_sin_declarar(text, uuid) from public, anon, authenticated;

-- 2. accion(): al finalizar, con lo declarado ya grabado, la diferencia tiene que estar cubierta ---
do $do$
declare
  v_def   text;
  v_ancla text := '    -- 9. Evento';
  v_nuevo text := $a$    -- (045) Lo declarado distinto del PDF: la diferencia va como sobrante o merma
    if p_accion = 'finalizar' and p_entidad in ('envasado', 'fraccionado') then
      declare v_sd jsonb := produccion._diferencia_sin_declarar(p_entidad, p_id);
      begin
        if v_sd is not null then
          raise exception using errcode = 'PC001', message = 'DIFERENCIA_SIN_DECLARAR', detail = v_sd::text;
        end if;
      end;
    end if;

$a$;
begin
  select pg_get_functiondef('produccion.accion(text, uuid, text, uuid, text, jsonb, uuid)'::regprocedure) into v_def;
  if (length(v_def) - length(replace(v_def, v_ancla, ''))) / length(v_ancla) <> 1 then
    raise exception '045: la ancla de accion() no aparece exactamente una vez';
  end if;
  execute replace(v_def, v_ancla, v_nuevo || v_ancla);
end $do$;
