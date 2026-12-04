# Comprobante de Producción — diseño

Fecha: 2026-12-04 · Estado: aprobado en chat por el usuario (partes 1–3); pruebas y spec a revisar

## Contexto

- Las órdenes se crean desde el PDF «Movimientos de Produccion» (fórmula → fabricación; «Fabrica
  Envasado» → envasados/fraccionados) o a mano. El PDF se lee en el navegador con pdf.js
  (`src/panel/leerPdf.ts` → fragmentos `{str, x, y, pagina}`) y **hoy no se guarda**.
- El papel tiene espacios en blanco que la planta completa a mano: vencimiento, lote y pesado de cada
  MP, tanque destinado, verificación de tanque limpio, observaciones, elaborado (firma/nombre) y control
  para liberación (pH, densidad, perfume, visual, controlado firma/fecha). El PDF de envasado no tiene
  Elaborado ni Control, y trae **varias órdenes** (bloques) en un mismo archivo.
- La app ya tiene casi todos esos datos: `fabricacion_mp` (lote, pesado), vencimientos (023),
  tanques, participaciones (quién y cuánto, 032), `controles` (pH, densidad, viscosidad, perfume,
  visual, comentarios, firmante, fecha), historial de rechazos.

## Decisiones del usuario

1. Al terminar, el **mismo PDF que se cargó** queda completado con nuestros datos; se previsualiza y se
   descarga desde el Historial (ficha de cada orden y pestaña nueva **«Comprobante de Producción»**).
2. **Un comprobante por PDF**: si el PDF trae varias órdenes, cada una completa sus renglones y el
   comprobante queda «Completo» cuando terminan todas.
3. Órdenes **sin PDF** (a mano o anteriores a esto): comprobante con **el mismo formato** armado por la app.
4. Datos sin lugar en el papel → **Observaciones**.
5. **Verificación de tanque limpio**: casilla nueva, **obligatoria** para iniciar una fabricación.
6. Enfoque **A**: se guarda el original; el comprobante se arma **en el navegador al abrirlo** (siempre
   con los últimos datos, nunca desactualizado). Sin copia fija.
7. «Usuario, fecha» va en un **pie de página** chico.

## 1. Datos — migración 034

- **Storage**: bucket privado `comprobantes`. Ruta `originales/<documento_id>.pdf`.
  - Lectura: `es_panel() or es_encargada()`. Escritura: `es_panel()`. Sin acceso anónimo ni de la tablet.
- **Tabla `produccion.documentos`**: `id uuid pk`, `tipo text check in ('formula','envasado')`,
  `lote text`, `fecha date`, `ruta text not null`, `subido_por uuid default auth.uid()`,
  `created_at timestamptz default now()`. RLS: leer panel/encargada; insertar panel.
- **Vínculo**: `fabricaciones.documento_id`, `envasados.documento_id`, `fraccionados.documento_id`
  (uuid null, fk) y `documento_bloque int` en las tres: índice de la orden en el orden de lectura del PDF
  (fórmulas de `leerFormulas`; bloques aplanados de `leerEnvasados`), para ubicar sus renglones. Un PDF de
  fórmula también puede traer varias fabricaciones. Las RPC de alta desde documento (`crear_fabricacion_formula`,
  `crear_envasado_documento`, `crear_fraccionado_documento`) aceptan `documento_id` y `documento_bloque`
  (parche por ancla, como 022–031).
- **Alta desde PDF**: primero se sube el archivo y se inserta el `documentos`; recién con su id se crean
  las órdenes. Si la subida falla, no se crea nada y se avisa. Un PDF que generó varias órdenes queda
  con un solo documento.
- **Tanque limpio**: `fabricaciones.tanque_limpio_por uuid` (core.funcionarios) y
  `tanque_limpio_at timestamptz`. RPC `verificar_tanque_limpio(p_fab uuid, p_empleado uuid)` (planta con
  su empleado; panel eligiendo la fabricante) — solo en cola, quien verifica tiene que ser fabricante
  activa. `accion()` iniciar fabricación sin verificación → **`TANQUE_SIN_VERIFICAR`**. Reanudar no lo
  pide de nuevo.
- `v_historial` suma al final `documento_id`, `documento_bloque` y los datos de tanque limpio (nombre y
  hora) para la ficha y el comprobante.

## 2. Qué se escribe y dónde

Se escribe **encima del PDF original** (pdf-lib, Helvetica 9 pt, tinta oscura). La posición de cada
espacio sale de los fragmentos del propio PDF: columna = x del rótulo de la tabla («Lote», «Pesado»),
renglón = y del código de ese renglón dentro de su bloque, campos = a la derecha/debajo de su rótulo
(«VENCIMIENTO», «Tanque destinado», «Verificacion de Tanque Limpio», «Nombre:», «pH», «Densidad»,
«Perfume», «Visual», «Firma:»/«Fecha:» de Controlado, «Observaciones»). **Si un rótulo no aparece, el dato
va a Observaciones**: nunca se pierde.

### Fórmula (fabricación)

| Espacio | Dato |
|---|---|
| FECHA VENCIMIENTO | vencimiento de la fabricación |
| Lote (renglón MP) | lote cargado; «Sin lote» si el código está en `mp_sin_lote` |
| Pesado (renglón MP) | ✓ si se pesó |
| Lote (renglón granel) | lote de la fabricación |
| Tanque destinado | código del tanque |
| Verificación de Tanque Limpio | ✓ nombre · dd/mm hh:mm |
| Elaborado · Nombre | fabricantes que participaron («Laura Paz · Eva Rey»); «Firma:» queda en blanco |
| pH / Densidad | del control aprobado |
| Perfume / Visual | OK / No OK |
| Controlado · Firma / Fecha | firmante del control aprobado / fecha y hora |
| Observaciones | viscosidad; comentarios de perfume, visual y control; rechazos previos con su motivo; litros declarados por quien la dejó a medias |

### Envasado / fraccionado (un comprobante por PDF)

| Espacio | Dato |
|---|---|
| FECHA VENCIMIENTO | vencimiento (si las órdenes difieren, cada una en Observaciones) |
| Lote (renglón granel) | lote de la fabricación de origen |
| Tanque destinado | tanque(s) del granel |
| Verificación de Tanque Limpio | la de la fabricación de ese tanque |
| Observaciones | por orden: «Producto: N u — Ana 300 u · Bea 298 u — terminado dd/mm hh:mm» o «pendiente» |

Los consumibles no se completan (no llevan lote).

### Sin PDF

La app arma una página con el mismo encabezado («Datos del Comprobante», LOTE Nº, FECHA, FECHA
VENCIMIENTO), la tabla (Código, Cantidad, Descripción, Lote, Pesado, Depósito) y las secciones del
modelo, completada con las mismas reglas.

### Pie de página

«Cargado por <usuario> el <fecha> · Comprobante generado el <fecha y hora>» (sin PDF: «Cargado a mano»).

## 3. Pantallas

- **Historial → «Comprobante de Producción»** (cuarto segmento junto a Tabla/Mes/Semana; mismo rango y
  buscador). Una fila por comprobante (por documento; las órdenes sin PDF, cada una): Fecha · Tipo ·
  Lote · Productos · Estado (**Completo** / **En curso · n de m**) · Cargado por · **Ver** · **Descargar**
  (`Comprobante-<Tipo>-<lote>.pdf`).
- **Ficha de la orden**: botón **«Comprobante»** → la misma vista previa (un envasado abre el de su PDF).
- **Vista previa**: modal con el PDF (visor del navegador) y «Descargar»; «Generando…» mientras se arma;
  si el original no se puede leer, lo dice y ofrece el formato armado.
- **Tablet**: al «Tomar» una fabricación, el paso de confirmar suma **«Verifiqué que el tanque T-NN está
  limpio»** (obligatoria; se une al paso del vencimiento cuando corresponde).
- **Panel**: «¿Quién la fabrica?» suma la misma casilla.
- Lo ven el panel y la encargada; la tablet no.
- **Demo**: sin storage → comprobantes con el formato armado; pestaña, vista previa y descarga andan.

## 4. Código

- `src/domain/comprobante.ts` (puro, testeable): de los fragmentos del original + los datos de la orden
  arma la lista de **escrituras** `{pagina, x, y, texto, tamaño}` y el texto de Observaciones; elige las
  anclas y el fallback.
- `src/panel/comprobante/generarPdf.ts`: pdf-lib (import dinámico, fuera del bundle principal) aplica
  las escrituras sobre el original o dibuja la página armada.
- `src/panel/comprobante/datosComprobante.ts`: lee documento, órdenes del documento, MP, participaciones,
  controles y el archivo del storage.
- `src/panel/historial/Comprobantes.tsx` (pestaña) y `VistaComprobante.tsx` (modal).
- Dependencia nueva: `pdf-lib`.

## 5. Pruebas

- **SQL** (`comprobante.test.sql`): documentos y vínculos; RLS de `documentos` (tablet no lee);
  `verificar_tanque_limpio` (solo fabricante activa, solo en cola); iniciar sin verificar →
  `TANQUE_SIN_VERIFICAR`; las RPC de alta guardan `documento_id`/`documento_bloque`.
- **Dominio** (`comprobante.test.ts`) con los fixtures existentes (`bactipro.json`,
  `envasado-limpiador.json`, `fraccionado-polvo.json`): cada dato cae en su rótulo/renglón; un rótulo
  faltante manda el dato a Observaciones; envasado con 3 bloques completa solo los terminados y marca
  «pendiente»; textos de Observaciones y pie.
- **Componentes**: pestaña (filas, estado n de m, Ver/Descargar), botón en la ficha, casilla de tanque
  limpio en tablet y panel.
- **e2e**: subir el PDF de fórmula (fixture) → terminar → Historial → Comprobante → descarga un PDF cuyo
  texto (pdf.js) contiene el lote de una MP, el tanque y el pH; demo: comprobante con formato armado.
- Repo público: los fixtures siguen siendo fórmulas inventadas.

## Fuera de alcance

- Firma digital/manuscrita (la línea «Firma:» de Elaborado queda para firmar a mano).
- Copia fija («congelar») del comprobante.
- Recuperar los PDF de órdenes anteriores (salen con el formato armado).
