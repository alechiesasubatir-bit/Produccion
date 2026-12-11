-- ProdControl · 049 — Nombre en Drive de los comprobantes sin PDF: llevan el producto entre el tipo y el lote,
-- así dos órdenes sueltas del mismo lote y día no se llaman igual.
-- · Envasado / fraccionado: la descripción del artículo (trae la presentación); si no hay, producto + presentación.
-- · Fabricación: el producto.
-- Las de un documento no cambian. El nombre se fija al crear la fila: las filas existentes quedan como están.
-- Parche por anclas sobre _drive_revisar_final (048): cada una tiene que aparecer exactamente una vez.
do $m$
declare
  v_def    text := pg_get_functiondef('produccion._drive_revisar_final(uuid, text, uuid)'::regprocedure);
  v_cambios text[][] := array[
    array[$a$  v_doc    record;
begin$a$, $b$  v_doc    record;
  v_producto text;
begin$b$],
    array[$a$      select 'Fabricacion', f.lote, (f.inicio at time zone 'America/Montevideo')::date into v_tipo, v_lote, v_fecha
      from produccion.fabricaciones f where f.id = p_id;$a$,
          $b$      select 'Fabricacion', f.lote, (f.inicio at time zone 'America/Montevideo')::date, p.nombre
        into v_tipo, v_lote, v_fecha, v_producto
      from produccion.fabricaciones f left join produccion.productos p on p.id = f.producto_id where f.id = p_id;$b$],
    array[$a$      select 'Envasado', coalesce(v.lote, f.lote), (v.inicio at time zone 'America/Montevideo')::date into v_tipo, v_lote, v_fecha
      from produccion.envasados v left join produccion.fabricaciones f on f.id = v.fabricacion_id where v.id = p_id;$a$,
          $b$      select 'Envasado', coalesce(v.lote, f.lote), (v.inicio at time zone 'America/Montevideo')::date,
             coalesce(nullif(trim(v.descripcion), ''), nullif(concat_ws(' ', p.nombre, pr.nombre), ''))
        into v_tipo, v_lote, v_fecha, v_producto
      from produccion.envasados v left join produccion.fabricaciones f on f.id = v.fabricacion_id
        left join produccion.productos p on p.id = f.producto_id
        left join produccion.presentaciones pr on pr.id = v.presentacion_id
      where v.id = p_id;$b$],
    array[$a$      select 'Fraccionado', x.lote, (x.inicio at time zone 'America/Montevideo')::date into v_tipo, v_lote, v_fecha
      from produccion.fraccionados x where x.id = p_id;$a$,
          $b$      select 'Fraccionado', x.lote, (x.inicio at time zone 'America/Montevideo')::date,
             coalesce(nullif(trim(x.descripcion), ''), nullif(concat_ws(' ', p.nombre, pr.nombre), ''))
        into v_tipo, v_lote, v_fecha, v_producto
      from produccion.fraccionados x left join produccion.productos p on p.id = x.producto_id
        left join produccion.presentaciones pr on pr.id = x.presentacion_id
      where x.id = p_id;$b$],
    array[$a$v_nombre := produccion._drive_nombre(array['Comprobante', v_tipo, v_lote, v_fecha::text]);$a$,
          $b$v_nombre := produccion._drive_nombre(array['Comprobante', v_tipo, v_producto, v_lote, v_fecha::text]);$b$]
  ];
  i int;
  v_veces int;
begin
  for i in 1 .. array_length(v_cambios, 1) loop
    v_veces := (length(v_def) - length(replace(v_def, v_cambios[i][1], ''))) / length(v_cambios[i][1]);
    if v_veces <> 1 then
      raise exception '049: el ancla % aparece % veces en _drive_revisar_final', i, v_veces;
    end if;
    v_def := replace(v_def, v_cambios[i][1], v_cambios[i][2]);
  end loop;
  execute v_def;
end $m$;
