# Pallet cerrado y pallet abierto — diseño

Fecha: 2026-12-30 · Estado: aprobado por el usuario (2026-12-30)

## Problema

Al pausar o finalizar un envasado o fraccionado se pide a cada operaria «lo suelto»: lo hecho desde cierta
hora que no fue a un pallet. La encargada tiene que calcularlo y se confunde:

- repite como suelto lo que acaba de declarar en un pallet;
- después de cada pallet tiene que declarar otra vez, casi siempre 0;
- un pallet empezado por una operaria y completado por otra no tiene dónde registrarse: la etiqueta sale con
  una parte o las unidades se cuentan dos veces.

## Resultado buscado

La encargada piensa solo en pallets: **cerrado** (completo) o **abierto** (a medias). Ninguna unidad se carga
dos veces y desaparece la palabra «suelto». **Las cantidades se cargan en un solo lugar: los dos cuadros de pallet.**

## Decisiones del usuario

1. «Pallet disponible» pasa a llamarse **Pallet cerrado** y sigue igual: unidades a nombre de una operaria.
2. Cuadro nuevo **Pallet abierto**, con las mismas opciones más **Cerrar pallet**.
3. Después de cargar se pregunta qué sigue: **Seguir**, **Pausar** o **Finalizar**.
4. En el pallet abierto se escribe **lo que agregó cada operaria**, no el total. El pallet va sumando.
5. Las cantidades van siempre a la operaria asignada; si hay varias, se pregunta de quién es.
6. **Pausar, Finalizar, Sacar y Pausa General no piden cantidades** en envasado y fraccionado: muestran un resumen y
   se confirma. Preguntar ahí volvía a generar la misma confusión. Se acepta que la app recuerde cargar, sin obligar.

## Pantalla (detalle de la orden en el Flujo)

```
PALLETS                               281 de 400 u
[ Pallet cerrado ]     [ Pallet abierto ]

Abierto · 75 u         Operaria A 75 u     [Agregar] [Cerrar pallet]
Nº 2 · 103 u           Operaria B          [Editar] [Borrar] [Etiqueta]
Nº 1 · 103 u           Operaria A          [Editar] [Borrar] [Etiqueta]
```

**Pallet cerrado.** Pide unidades y, si hay varias candidatas, de quién es. Si la orden tiene un pallet abierto,
antes pregunta «¿Es el que estaba abierto con 75 u?». Sí → sigue por «Cerrar pallet» de ese pallet. No → es otro.

**Pallet abierto.** Pide cuánto agregó y de quién es. Antes de confirmar muestra el resultado:
«Ya tiene 75 u. Con esto queda en 103 u: contalo y verificá». Si pasa del pallet cerrado más grande de la
orden, avisa sin bloquear. Puede haber varios abiertos (dos operarias, cada una con el suyo): «Agregar» está en
cada uno y el cuadro grande empieza uno nuevo.

**Cerrar pallet.** Pregunta «¿Se agregó algo más antes de cerrarlo?» (vacío = no). El pallet recibe número,
etiqueta en Drive y aviso push con el total, como cualquier pallet cerrado.

## Acciones

Después de guardar un pallet: «¿Y ahora?».

| Acción | Efecto |
|---|---|
| Seguir | Nada más: la operaria sigue trabajando |
| Pausar | Pausa la orden, sin más preguntas |
| Finalizar | Termina la orden. Los pallets que sigan abiertos se cierran con su etiqueta |

«¿Y ahora?» aparece solo con la orden activa. En una orden pausada o finalizada el pallet se guarda y listo.
Con una sola operaria, Pausar y Finalizar desde acá van directo; con más de una se muestra antes el resumen, para
mirar a las demás.

### Resumen al tocar Pausar, Finalizar o Sacar

```
¿Pausar la orden?
Operaria A    103 u cerradas · 40 u en pallet abierto
Operaria B    103 u cerradas · sin cargar nada desde las 11:56
[Pausar]      [Falta cargar algo]
```

Sin campos para escribir. «Sin cargar nada desde…» aparece si pasaron más de 10 minutos desde que empezó el tramo
abierto (su última carga, su última pausa o cuando entró). Lo declarado antes sin pallet se muestra como «N u sin
pallet». «Falta cargar algo» cierra el resumen y lleva a los cuadros de pallet. Sacar muestra solo a
la que se va.

**Finalizar:** si lo cargado no coincide con lo pedido, la base ya lo rechaza (045). El aviso dice «Hay 360 de 400:
faltan 40» y ofrece «Falta cargar algo» o declarar el sobrante o la merma, como hoy.

**Pausa General:** el mismo resumen con todas las órdenes, con la misma marca de «sin cargar». Se confirma una sola vez. Se quita la casilla «Pausar sin declarar cantidad» del fraccionado, que ya no hace
falta. **Excepción:** el etiquetado no usa pallets y las operarias salen de la orden, así que ahí se siguen pidiendo
sus unidades.

**Cargar después:** con la orden pausada, o cuando la operaria ya salió, se puede cargar igual a su nombre. En «¿De
quién es?» aparecen primero las que están trabajando y después las demás que pasaron por la orden.

## Base de datos (migración 078)

`accion()` y `pausa_general()` **no se modifican**: el navegador manda 0 por cada operaria de envasado y fraccionado,
que ya se acepta sin motivo (077). Las unidades están en los tramos de los pallets.

- `pallets_abiertos`: `id`, `entidad`, `entidad_id`, `abierto_at`, `pallet_id` (null mientras está abierto; al
  cerrarlo, el pallet que se creó).
- `pallet_aportes`: `id` (lo genera el navegador), `pallet_abierto_id`, `empleado_id`, `participacion_id`,
  `unidades > 0`, `creado_at` y quién lo registró.
- Lectura para panel y encargada (RLS, como `pallets`); escritura solo por RPC; ambas tablas en Realtime.

RPC, todas con `_permiso_pallet` y el lock de la orden:

- `cargar_aporte(p_id, p_abierto, p_entidad, p_entidad_id, p_unidades, p_empleado, p_registra)`: guarda un aporte;
  si `p_abierto` no existe, crea el pallet abierto. Cierra el tramo abierto de la operaria con esas unidades y le abre
  otro, igual que `declarar_pallet` (075); sin tramo abierto, tramo instantáneo. Repetir un `p_id` ya guardado no hace
  nada: reintentar tras un corte de red no duplica.
- `cerrar_pallet_abierto(p_id, p_registra)`: crea la fila en `pallets` con la suma. Cerrar uno ya cerrado devuelve
  el mismo pallet.
- `editar_aporte` y `borrar_aporte`: corrigen el tramo; si el pallet ya está cerrado, recalculan sus unidades y la
  etiqueta se vuelve a subir. Un pallet abierto sin aportes se borra.

Cambios en lo existente: `declarar_pallet` acepta a cualquier operaria que haya pasado por la orden, no solo a las que
tienen el tramo abierto (sin elegir, sigue tomando a la única que trabaja). En un pallet cerrado que viene de aportes, `editar_pallet` se rechaza (se edita cada
aporte), `borrar_pallet` anula todos sus aportes y `adjudicar_pallet` no aplica. En esos pallets `empleado_id` se
completa solo si todos los aportes son de la misma operaria.

Al pasar una orden a `finalizado`, un trigger cierra sus pallets abiertos en la misma transacción, sin importar desde
dónde se finalizó.

El nivel del tanque, el Historial y la Productividad no cambian: leen las participaciones.

## Errores

- Si el pallet se guarda y la pausa o el cierre falla: «El pallet quedó guardado. No se pudo pausar: …», con la
  opción de reintentar solo la acción.
- Dos tablets a la vez: el lock de la orden las pone en fila y Realtime actualiza la otra pantalla.
- Agregar a un pallet que otra persona ya cerró: se rechaza con «Ese pallet ya se cerró».

## Qué no cambia

- Etiquetado: sigue pidiendo unidades donde ya las pide. Fabricación: sigue sin declarar.
- DEMO: no muestra pallets, así que mantiene la pregunta de cantidad actual.
- Órdenes en marcha al publicar: lo ya declarado sin pallet se conserva y suma; no se convierte en pallet abierto.

## Pruebas

- **pgTAP:** un pallet con aportes de dos operarias cierra con la suma y cada una conserva lo suyo; reintento con el
  mismo id; pallet ya cerrado; cierre al finalizar; editar y borrar aportes, abierto y cerrado; permisos.
- **Vitest:** Pausar, Finalizar y Sacar no muestran campos de cantidad y mandan 0; el resumen marca a quien no cargó;
  «Falta cargar algo» no pausa; «¿Y ahora?»; total antes de confirmar; «¿Es el que estaba abierto?»; Pausa General pide
  números solo en etiquetado; falla de la acción con el pallet ya guardado.
- **A mano:** en tablet, con dos operarias, antes de publicar. Los pgTAP, fuera del horario de planta.

## Supuestos confirmados

1. Al finalizar, lo que quedó en un pallet abierto se cierra como un pallet más, con etiqueta.
2. Puede haber más de un pallet abierto por orden.
3. Toda unidad fuera de un pallet cerrado se carga en un pallet abierto; no queda la opción «suelto».
