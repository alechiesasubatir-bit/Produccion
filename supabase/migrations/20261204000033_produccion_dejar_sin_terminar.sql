-- ProdControl · 033 — «Dejar sin terminar». La última persona en una orden ya no está obligada a
-- finalizarla: sale declarando lo que hizo (032) y la orden queda PAUSADA y SIN NADIE, con el aviso
-- «sin operaria», para que el panel asigne a otra persona o una fabricante la tome y siga.
-- · accion(): la última puede salir (antes ULTIMA_OPERARIA); si la orden corría, se pausa (evento
--   pausar con {"deja": true}, así el tiempo efectivo se corta ahí) y se avisa.
-- · Reanudar una orden sin nadie exige quién la retoma (la elegida entra a la orden); sin persona,
--   FABRICANTE_REQUERIDA / OPERARIA_REQUERIDA (antes el panel la reanudaba a nombre de la asignada).
-- · El aviso se va cuando alguien se suma, la reanuda, la finaliza o la cancela.
-- Secciones: 1. _sin_nadie · 2. accion() · 3. revisar_alertas()

-- 1. ¿La orden quedó pausada y sin nadie? ------------------------------------------------------------
create function produccion._sin_nadie(p_entidad text, p_id uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((
    case p_entidad
      when 'fabricacion' then (select f.estado = 'pausada' from produccion.fabricaciones f where f.id = p_id)
      when 'envasado'    then (select v.estado = 'pausado' from produccion.envasados v where v.id = p_id)
      else                    (select x.estado = 'pausado' from produccion.fraccionados x where x.id = p_id)
    end), false)
    and not exists (
      select 1 from produccion.participaciones pa
      where pa.entidad = p_entidad and pa.entidad_id = p_id and pa.hasta is null);
$$;
revoke execute on function produccion._sin_nadie(text, uuid) from public, anon;

-- Reemplaza cada ancla por su texto en la definición vigente; exige una sola aparición de cada una.
create or replace function pg_temp._parchar(p_fn regprocedure, p_pares text[]) returns void
language plpgsql as $$
declare
  v_def text := pg_get_functiondef(p_fn);
  i     int;
begin
  for i in 1 .. array_length(p_pares, 1) by 2 loop
    if (length(v_def) - length(replace(v_def, p_pares[i], ''))) / length(p_pares[i]) <> 1 then
      raise exception '033: ancla % de % no encontrada una sola vez', (i + 1) / 2, p_fn;
    end if;
    v_def := replace(v_def, p_pares[i], p_pares[i + 1]);
  end loop;
  execute v_def;
end;
$$;

-- 2. accion() --------------------------------------------------------------------------------------
select pg_temp._parchar('produccion.accion(text, uuid, text, uuid, text, jsonb, uuid)'::regprocedure, array[
  -- variable: quien sale es la última
  E'  v_abiertas  int;\n',
  E'  v_abiertas  int;\n  v_deja      boolean := false;\n',

  -- la última ya no está obligada a finalizar
  E'      if v_abiertas = 1 then\n        raise exception using errcode = ''PC001'', message = ''ULTIMA_OPERARIA'';\n      end if;\n',
  E'      -- (033) la última puede dejarla sin terminar: queda pausada, sin nadie, para que siga otra\n'
  || E'      v_deja := v_abiertas = 1;\n',

  -- reanudar una orden sin nadie: entra quien la retoma
  E'    -- 5a. (031) Una fabricación no se inicia sin fabricante\n',
  E'    -- (033) Reanudar una orden que quedó sin nadie: entra quien la retoma; sin persona no se reanuda\n'
  || E'    if p_accion = ''reanudar'' and v_abiertas = 0 then\n'
  || E'      if p_empleado_id is null then\n'
  || E'        raise exception using errcode = ''PC001'',\n'
  || E'          message = case when p_entidad = ''fabricacion'' then ''FABRICANTE_REQUERIDA'' else ''OPERARIA_REQUERIDA'' end;\n'
  || E'      end if;\n'
  || E'      if not exists (\n'
  || E'        select 1 from produccion.operarias o\n'
  || E'        join core.funcionarios f on f.id = o.empleado_id\n'
  || E'        where o.empleado_id = p_empleado_id and o.activo and f.estado <> ''baja''\n'
  || E'      ) then\n'
  || E'        raise exception using errcode = ''PC001'', message = ''OPERARIA_INACTIVA'';\n'
  || E'      end if;\n'
  || E'      if exists (\n'
  || E'        select 1 from produccion.operarias o where o.empleado_id = p_empleado_id\n'
  || E'          and o.rol <> case when p_entidad = ''fabricacion'' then ''fabricante'' else ''operaria'' end\n'
  || E'      ) then\n'
  || E'        raise exception using errcode = ''PC001'', message = ''ROL_NO_PERMITIDO'';\n'
  || E'      end if;\n'
  || E'      perform produccion._abrir_participacion(p_entidad, p_id, p_empleado_id);\n'
  || E'      v_abiertas := 1;\n'
  || E'    end if;\n\n'
  || E'    -- 5a. (031) Una fabricación no se inicia sin fabricante\n',

  -- la última que la deja: se pausa (si corría) y se avisa
  E'    -- 7. Efectos en la orden\n',
  E'    -- 7. Efectos en la orden\n'
  || E'    -- (033) la última que la deja: si corría se pausa (el tiempo efectivo se corta acá) y se avisa\n'
  || E'    if v_deja then\n'
  || E'      if v_estado in (''fabricando'', ''activo'') then\n'
  || E'        if p_entidad = ''fabricacion'' then\n'
  || E'          update produccion.fabricaciones set estado = ''pausada'' where id = p_id;\n'
  || E'        elsif p_entidad = ''envasado'' then\n'
  || E'          update produccion.envasados set estado = ''pausado'' where id = p_id;\n'
  || E'        else\n'
  || E'          update produccion.fraccionados set estado = ''pausado'' where id = p_id;\n'
  || E'        end if;\n'
  || E'        insert into produccion.eventos (registra_empleado, entidad, entidad_id, accion, empleado_id, usuario_id, dispositivo, datos)\n'
  || E'        values (p_registra, p_entidad, p_id, ''pausar'', p_empleado_id, auth.uid(), v_disp, ''{"deja": true}'');\n'
  || E'      end if;\n'
  || E'      insert into produccion.alertas (tipo, entidad, entidad_id, texto)\n'
  || E'      select ''sin_operaria'', p_entidad, p_id,\n'
  || E'             format(''%s quedó sin terminar: asigná a alguien para que siga.'', coalesce(nullif(q.nombre, ''''), ''Una orden''))\n'
  || E'      from (select case p_entidad\n'
  || E'        when ''fabricacion'' then (\n'
  || E'          select concat_ws('' '', ''Fabricación de'', pr.nombre, t.codigo) from produccion.fabricaciones f\n'
  || E'          left join produccion.productos pr on pr.id = f.producto_id\n'
  || E'          left join produccion.tanques t on t.id = f.tanque_id where f.id = p_id)\n'
  || E'        when ''envasado'' then (\n'
  || E'          select concat_ws('' '', ''Envasado de'', pr.nombre, pe.nombre) from produccion.envasados v\n'
  || E'          left join produccion.fabricaciones f on f.id = v.fabricacion_id\n'
  || E'          left join produccion.productos pr on pr.id = coalesce(f.producto_id, v.granel_id)\n'
  || E'          left join produccion.presentaciones pe on pe.id = v.presentacion_id where v.id = p_id)\n'
  || E'        else (\n'
  || E'          select concat_ws('' '', ''Fraccionado de'', coalesce(pr.nombre, x.descripcion), pe.nombre) from produccion.fraccionados x\n'
  || E'          left join produccion.productos pr on pr.id = x.producto_id\n'
  || E'          left join produccion.presentaciones pe on pe.id = x.presentacion_id where x.id = p_id)\n'
  || E'        end as nombre) q\n'
  || E'      on conflict (tipo, entidad_id) do nothing;\n'
  || E'    end if;\n',

  -- alguien la retoma (o se cierra): el aviso se va
  E'    -- 9. Evento\n',
  E'    -- (033) alguien la retoma, o se cierra: se va el aviso de «quedó sin terminar»\n'
  || E'    if p_accion in (''sumarse'', ''reanudar'', ''finalizar'', ''cancelar'') then\n'
  || E'      delete from produccion.alertas\n'
  || E'      where tipo = ''sin_operaria'' and entidad = p_entidad and entidad_id = p_id\n'
  || E'        and not produccion._sin_nadie(p_entidad, p_id);\n'
  || E'    end if;\n\n'
  || E'    -- 9. Evento\n'
]);

-- 3. revisar_alertas(): el aviso de una orden dejada sin terminar sigue mientras esté sin nadie -----
select pg_temp._parchar('produccion.revisar_alertas()'::regprocedure, array[
  E'           where a.entidad = ''fraccionado'' and x.id = a.entidad_id and x.estado = ''cola''));',
  E'           where a.entidad = ''fraccionado'' and x.id = a.entidad_id and x.estado = ''cola''\n'
  || E'           union all\n'
  || E'           -- (033) dejada sin terminar: pausada y sin nadie\n'
  || E'           select 1 where produccion._sin_nadie(a.entidad, a.entidad_id)));'
]);
