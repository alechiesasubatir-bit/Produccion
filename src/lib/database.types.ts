// Tipos de la base (formato de `supabase gen types`).
// El generador del MCP solo emite el esquema public, así que `produccion` se escribe a mano
// desde supabase/migrations/ (001–026). Al cambiar una migración, actualizar acá.

import type { ControlHistorial } from '../domain/control'
import type { RolPersona } from '../domain/roles'
import type { EntidadAccion } from '../domain/acciones'
import type { OperariaEnOrden, Participacion } from '../domain/participaciones'

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type ConsumibleHistorial = {
  codigo: string
  descripcion: string
  cantidad: number
  lote: string | null
  cargado_nombre: string | null
  cargado_at: string | null
}

type Ts = string // timestamptz en ISO
type Uuid = string

type EstadoFabricacion = 'cola' | 'fabricando' | 'pausada' | 'en_control' | 'para_envasar' | 'finalizada' | 'cancelada'
type EstadoTarea = 'cola' | 'activo' | 'pausado' | 'finalizado' | 'cancelado'
type EntidadEvento = 'fabricacion' | 'envasado' | 'fraccionado'
export type TipoProducto = 'liquido' | 'denso' | 'polvo'

// Row completo; Insert hace opcionales las columnas con default.
type Tabla<Row, Opcionales extends keyof Row, Requeridas extends keyof Row = Exclude<keyof Row, Opcionales>> = {
  Row: Row
  Insert: Pick<Row, Requeridas> & Partial<Pick<Row, Opcionales>>
  Update: Partial<Row>
  Relationships: []
}

type Vista<Row> = { Row: Row; Relationships: [] }

// Relaciones (FK) que el cliente usa en embeds de PostgREST, p. ej. envasados → presentaciones.
type ConRelaciones<T, R> = Omit<T, 'Relationships'> & { Relationships: R }

export type Database = {
  __InternalSupabase: { PostgrestVersion: '14.5' }
  public: {
    Tables: {
      perfiles: Tabla<
        {
          activo: boolean
          created_at: Ts
          email: string | null
          equipo_id: string | null
          id: Uuid
          nombre: string | null
          rol: string
          rol_mantenimiento: string | null
          rol_produccion: 'panel' | 'planta' | 'encargada' | null
          updated_at: Ts
        },
        'activo' | 'created_at' | 'email' | 'equipo_id' | 'nombre' | 'rol' | 'rol_mantenimiento' | 'rol_produccion' | 'updated_at'
      >
    }
    Views: { [_ in never]: never }
    Functions: { [_ in never]: never }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
  // Solo lo que ProdControl lee de core (expuesto en la API; select abierto a authenticated).
  core: {
    Tables: {
      funcionarios: {
        Row: { id: Uuid; nombre: string; foto_url: string | null; sector: string; estado: string }
        Insert: never
        Update: never
        Relationships: []
      }
    }
    Views: { [_ in never]: never }
    Functions: { [_ in never]: never }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
  produccion: {
    Tables: {
      productos: Tabla<
        {
          id: Uuid
          nombre: string
          codigo: string | null
          color: string
          tipo: TipoProducto
          litros_hora_std: number | null
          /** Meses de vida útil (1–120); null = vencimiento manual. */
          vida_util_meses: number | null
          activo: boolean
          created_at: Ts
        },
        'id' | 'codigo' | 'color' | 'tipo' | 'litros_hora_std' | 'vida_util_meses' | 'activo' | 'created_at'
      >
      presentaciones: Tabla<
        { id: Uuid; nombre: string; litros_equiv: number; activo: boolean },
        'id' | 'activo'
      >
      tanques: Tabla<
        { id: Uuid; codigo: string; capacidad_l: number; orden: number; activo: boolean },
        'id' | 'orden' | 'activo'
      >
      // pin_hash / pin_intentos / pin_bloqueado_hasta no son legibles por authenticated
      operarias: Tabla<
        {
          empleado_id: Uuid
          categoria: string | null
          color_avatar: string | null
          activo: boolean
          rol: RolPersona
        },
        'categoria' | 'color_avatar' | 'activo' | 'rol'
      >
      fabricaciones: Tabla<
        {
          id: Uuid
          /** null: en cola, el tanque se asigna después (029). */
          tanque_id: Uuid | null
          producto_id: Uuid
          litros: number
          lote: string | null
          vencimiento: string | null
          fecha_formula: string | null
          origen: 'formula' | 'stock'
          estado: EstadoFabricacion
          operaria_id: Uuid | null
          inicio: Ts | null
          fin: Ts | null
          creado_por: Uuid | null
          created_at: Ts
          /** Marcada «Prioridad alta» al crearla: entró primera en la cola (030). */
          prioritaria: boolean
          /** Posición en la cola (menor = antes). La pone la base; solo cambia con ordenar_cola (030). */
          orden_cola: number | null
          /** PDF original del que salió (034) y su lugar en él (índice en el orden de lectura). */
          documento_id: Uuid | null
          documento_bloque: number | null
          /** Quién verificó que el tanque está limpio y cuándo (034): obligatorio para iniciar. */
          tanque_limpio_por: Uuid | null
          tanque_limpio_at: Ts | null
        },
        | 'id'
        | 'lote'
        | 'vencimiento'
        | 'fecha_formula'
        | 'origen'
        | 'prioritaria'
        | 'orden_cola'
        | 'documento_id'
        | 'documento_bloque'
        | 'tanque_limpio_por'
        | 'tanque_limpio_at'
        | 'estado'
        | 'operaria_id'
        | 'inicio'
        | 'fin'
        | 'creado_por'
        | 'created_at'
      >
      controles: Tabla<
        {
          id: Uuid
          fabricacion_id: Uuid
          intento: number
          /** Tilde general «lleva parámetros» (028): sin él no hay valores. */
          con_parametros: boolean
          ph: number | null
          densidad: number | null
          viscosidad: number | null
          perfume_ok: boolean | null
          perfume_comentario: string | null
          visual_ok: boolean | null
          visual_comentario: string | null
          observaciones: string | null
          resultado: 'aprobado' | 'rechazado'
          /** Usuario del panel que firmó (null si firmó una operaria en la tablet, 025). */
          firmado_por: Uuid | null
          /** Operaria que firmó en la tablet (025). */
          firmado_empleado: Uuid | null
          firmado_nombre: string
          origen: 'panel' | 'tablet'
          created_at: Ts
        },
        | 'id'
        | 'con_parametros'
        | 'ph'
        | 'densidad'
        | 'viscosidad'
        | 'perfume_ok'
        | 'perfume_comentario'
        | 'visual_ok'
        | 'visual_comentario'
        | 'observaciones'
        | 'created_at'
      >
      // Códigos de MP que no llevan lote (agua desionizada, agua de OSE). Solo lectura (024).
      mp_sin_lote: Tabla<{ codigo: string; descripcion: string }, never>
      /** PDF original subido al crear órdenes desde PDF (034); el archivo está en el bucket `comprobantes`. */
      documentos: Tabla<
        { id: Uuid; tipo: 'formula' | 'envasado'; lote: string | null; fecha: string | null; ruta: string; subido_por: Uuid | null; created_at: Ts },
        'id' | 'lote' | 'fecha' | 'subido_por' | 'created_at'
      >
      fabricacion_mp: Tabla<
        {
          id: Uuid
          fabricacion_id: Uuid
          orden: number
          codigo: string
          descripcion: string
          cantidad: number
          lote: string | null
          pesado: boolean
          cargado_por: Uuid | null
          cargado_at: Ts | null
        },
        'id' | 'lote' | 'pesado' | 'cargado_por' | 'cargado_at'
      >
      envasados: ConRelaciones<
        Tabla<
        {
          id: Uuid
          fabricacion_id: Uuid | null
          presentacion_id: Uuid
          cantidad: number
          lote: string | null
          codigo: string | null
          descripcion: string | null
          granel_id: Uuid | null
          litros_granel: number | null
          etiquetado: string | null
          etiqueta_id: Uuid | null
          operaria_1: Uuid | null
          operaria_2: Uuid | null
          estado: EstadoTarea
          inicio: Ts | null
          fin: Ts | null
          creado_por: Uuid | null
          created_at: Ts
          /** Solo si la fabricación del tanque no tiene fecha (granel de stock). */
          vencimiento: string | null
          documento_id: Uuid | null
          documento_bloque: number | null
        },
        'id' | 'lote' | 'codigo' | 'descripcion' | 'granel_id' | 'litros_granel' | 'etiquetado' | 'etiqueta_id' | 'operaria_1' | 'operaria_2' | 'estado' | 'inicio' | 'fin' | 'creado_por' | 'created_at' | 'vencimiento' | 'documento_id' | 'documento_bloque'
        >,
        [
          {
            foreignKeyName: 'envasados_presentacion_id_fkey'
            columns: ['presentacion_id']
            isOneToOne: false
            referencedRelation: 'presentaciones'
            referencedColumns: ['id']
          },
        ]
      >
      fraccionados: Tabla<
        {
          id: Uuid
          tipo: string
          descripcion: string | null
          producto_id: Uuid | null
          presentacion_id: Uuid | null
          cantidad: number
          lote: string | null
          codigo: string | null
          etiquetado: string | null
          etiqueta_id: Uuid | null
          operaria_id: Uuid | null
          estado: EstadoTarea
          inicio: Ts | null
          fin: Ts | null
          creado_por: Uuid | null
          created_at: Ts
          vencimiento: string | null
          documento_id: Uuid | null
          documento_bloque: number | null
        },
        | 'vencimiento'
        | 'documento_id'
        | 'documento_bloque'
        | 'id'
        | 'descripcion'
        | 'producto_id'
        | 'presentacion_id'
        | 'lote'
        | 'codigo'
        | 'etiquetado'
        | 'etiqueta_id'
        | 'operaria_id'
        | 'estado'
        | 'inicio'
        | 'fin'
        | 'creado_por'
        | 'created_at'
      >
      consumibles: Tabla<
        {
          id: Uuid
          entidad: 'envasado' | 'fraccionado'
          entidad_id: Uuid
          orden: number
          codigo: string
          descripcion: string
          cantidad: number
          lote: string | null
          cargado_por: Uuid | null
          cargado_at: Ts | null
        },
        'id' | 'lote' | 'cargado_por' | 'cargado_at'
      >
      participaciones: Tabla<
        {
          id: Uuid
          entidad: EntidadEvento
          entidad_id: Uuid
          empleado_id: Uuid
          desde: Ts
          hasta: Ts | null
          cantidad: number | null
          unidad: 'L' | 'kg' | null
          cantidad_corregida: number | null
          corregida_por: Uuid | null
          corregida_at: Ts | null
          motivo: string | null
        },
        'id' | 'desde' | 'hasta' | 'cantidad' | 'unidad' | 'cantidad_corregida' | 'corregida_por' | 'corregida_at' | 'motivo'
      >
      etiquetas: Tabla<
        {
          id: Uuid
          nombre: string
          activo: boolean
          created_at: Ts
        },
        'id' | 'activo' | 'created_at'
      >
      eventos: Tabla<
        {
          id: number
          entidad: EntidadEvento
          entidad_id: Uuid
          accion: 'crear' | 'iniciar' | 'sumarse' | 'salir' | 'pausar' | 'reanudar' | 'finalizar' | 'cancelar' | 'editar' | 'corregir' | 'aprobar' | 'rechazar'
          empleado_id: Uuid | null
          usuario_id: Uuid | null
          registra_empleado: Uuid | null
          dispositivo: string | null
          at: Ts
          datos: Json
        },
        'id' | 'empleado_id' | 'usuario_id' | 'registra_empleado' | 'dispositivo' | 'at' | 'datos'
      >
      // Parámetros de liberación que envió la fabricante y todavía nadie resolvió (037).
      parametros_enviados: Tabla<
        {
          fabricacion_id: Uuid
          con_parametros: boolean
          ph: number | null
          densidad: number | null
          viscosidad: number | null
          perfume_ok: boolean | null
          perfume_comentario: string | null
          visual_ok: boolean | null
          visual_comentario: string | null
          observaciones: string | null
          cargado_empleado: Uuid | null
          cargado_at: Ts
        },
        'cargado_at'
      >
      // Pallets disponibles de un envasado o fraccionado (039).
      pallets: Tabla<
        {
          id: Uuid
          entidad: 'envasado' | 'fraccionado'
          entidad_id: Uuid
          numero: number
          unidades: number
          declarado_por: Uuid | null
          declarado_empleado: Uuid | null
          declarado_at: Ts
          retirado_at: Ts | null
          retirado_por: Uuid | null
          retirado_empleado: Uuid | null
          /** 075: de qué operaria es (sus unidades suman a lo hecho por ella). */
          empleado_id: Uuid | null
          /** 075: el tramo de la operaria que lleva las unidades (null en pallets anteriores a la 075). */
          participacion_id: Uuid | null
        },
        'id' | 'declarado_at' | 'empleado_id' | 'participacion_id'
      >
      // Pallet abierto (078): junta aportes hasta que se cierra (pallet_id).
      pallets_abiertos: Tabla<
        { id: Uuid; entidad: 'envasado' | 'fraccionado'; entidad_id: Uuid; abierto_at: Ts; pallet_id: Uuid | null },
        'abierto_at' | 'pallet_id'
      >
      // Lo que agregó cada operaria a un pallet abierto (078); participacion_id: su tramo.
      pallet_aportes: Tabla<
        {
          id: Uuid
          pallet_abierto_id: Uuid
          empleado_id: Uuid
          participacion_id: Uuid | null
          unidades: number
          creado_at: Ts
          creado_por: Uuid | null
          creado_empleado: Uuid | null
        },
        'creado_at' | 'participacion_id' | 'creado_por' | 'creado_empleado'
      >
      // Artículos del sistema de stock (042): presentación, contenido y producto base deducidos de la descripción.
      articulos: Tabla<
        {
          codigo: string
          descripcion: string
          producto_base: string | null
          presentacion: string | null
          contenido: number | null
          activo: boolean
          actualizado_at: Ts
        },
        'producto_base' | 'presentacion' | 'contenido' | 'activo' | 'actualizado_at'
      >
      // Consumibles por unidad de cada artículo (042).
      articulo_consumibles: Tabla<
        {
          id: Uuid
          articulo_codigo: string
          codigo: string
          descripcion: string
          cantidad: number
          orden: number
        },
        'id' | 'orden'
      >
      // Renglones de sobrante y merma de cada orden, con la copia de los consumibles (042).
      sobrantes_mermas: Tabla<
        {
          id: Uuid
          entidad: 'envasado' | 'fraccionado'
          entidad_id: Uuid
          tipo: 'sobrante' | 'merma'
          articulo_codigo: string
          descripcion: string
          unidades: number
          consumibles: Json | null
          cargado_por: Uuid | null
          cargado_empleado: Uuid | null
          cargado_at: Ts
          declaracion_id: Uuid | null
        },
        'id' | 'consumibles' | 'cargado_por' | 'cargado_empleado' | 'cargado_at' | 'declaracion_id'
      >
      // TXT de merma (egreso) o sobrante (ingreso) declarado a Macrosoft (050).
      declaraciones_macrosoft: Tabla<
        {
          id: Uuid
          tipo: 'merma' | 'sobrante'
          declarado_at: Ts
          declarado_por: Uuid | null
          declarado_email: string | null
          archivo: string
          contenido: string
          renglones: number
        },
        'id' | 'declarado_at' | 'declarado_por' | 'declarado_email'
      >
      // Firmas de las personas habilitadas para liberar (037): usuario del panel o encargada.
      firmas: Tabla<
        {
          id: Uuid
          perfil_id: Uuid | null
          empleado_id: Uuid | null
          nombre: string
          archivo: string
          activo: boolean
          actualizada_at: Ts
        },
        'id' | 'activo' | 'actualizada_at'
      >
      alertas: Tabla<
        {
          id: Uuid
          tipo: 'exceso_9h' | 'desvio_estandar' | 'pausa_larga' | 'falta_envasado' | 'sin_operaria' | 'sin_control' | 'granel_excedido' | 'liberar' | 'pallet' | 'operaria_libre' | 'tanque_libre' | 'falta_etiquetado'
          entidad: EntidadEvento | null
          entidad_id: Uuid | null
          texto: string
          creada: Ts
          leida: boolean
          pospuesta_hasta: Ts | null
        },
        'id' | 'entidad' | 'entidad_id' | 'creada' | 'leida' | 'pospuesta_hasta'
      >
      asignaciones: Tabla<
        {
          id: Uuid
          entidad: 'envasado' | 'fraccionado'
          entidad_id: Uuid
          empleado_id: Uuid
          asignada_por: Uuid | null
          registra_empleado: Uuid | null
          created_at: Ts
        },
        'id' | 'asignada_por' | 'registra_empleado' | 'created_at'
      >
      pausas_generales: Tabla<
        { id: Uuid; inicio: Ts; fin: Ts | null; iniciada_por: Uuid | null; terminada_por: Uuid | null },
        'id' | 'inicio' | 'fin' | 'iniciada_por' | 'terminada_por'
      >
      // Cola de PDF a Google Drive (048): nadie escribe directo, solo las funciones drive_*.
      drive_envios: Tabla<
        {
          id: Uuid
          clave: string
          clase: 'original' | 'final' | 'etiqueta'
          carpeta: 'FABRICACION' | 'ENVASADO' | 'FRACCIONADO' | 'TERMINADAS' | 'ETIQUETAS'
          documento_id: Uuid | null
          entidad: EntidadEvento | null
          entidad_id: Uuid | null
          pallet_id: Uuid | null
          subcarpeta: string | null
          nombre: string
          pendiente: boolean
          version: number
          tomado_hasta: Ts | null
          drive_id: string | null
          drive_url: string | null
          subido_at: Ts | null
          intentos: number
          ultimo_error: string | null
          proximo_intento: Ts
          created_at: Ts
        },
        | 'id'
        | 'documento_id'
        | 'entidad'
        | 'entidad_id'
        | 'pallet_id'
        | 'subcarpeta'
        | 'pendiente'
        | 'version'
        | 'tomado_hasta'
        | 'drive_id'
        | 'drive_url'
        | 'subido_at'
        | 'intentos'
        | 'ultimo_error'
        | 'proximo_intento'
        | 'created_at'
      >
      pausa_general_ordenes: Tabla<
        { pausa_id: Uuid; entidad: EntidadEvento; entidad_id: Uuid; estaba: 'en_curso' | 'pausada'; operarias: Uuid[] },
        'operarias'
      >
    }
    Views: {
      v_operarias: Vista<{
        empleado_id: Uuid
        nombre: string
        foto_url: string | null
        categoria: string | null
        color_avatar: string | null
        activo: boolean
        rol: RolPersona
      }>
      // Toda operaria que alguna vez lo fue (también inactivas y dadas de baja): para nombrar el pasado.
      v_nombres_operarias: Vista<{
        empleado_id: Uuid
        nombre: string
      }>
      v_tanque_estado: Vista<{
        tanque_id: Uuid
        codigo: string
        capacidad_l: number
        orden: number
        estado: 'libre' | 'cola' | 'fabricando' | 'pausada' | 'en_control' | 'para_envasar' | 'cola_env' | 'envasando' | 'env_pausado'
        fabricacion_id: Uuid | null
        producto_id: Uuid | null
        producto: string | null
        color: string | null
        litros: number | null
        litros_restantes: number | null
        envasado_id: Uuid | null
        operaria_id: Uuid | null
        inicio: Ts | null
        producto_tipo: TipoProducto | null
      }>
      v_flujo: Vista<{
        entidad: EntidadEvento
        id: Uuid
        estado: EstadoFabricacion | EstadoTarea
        producto: string | null
        color: string | null
        tanque_codigo: string | null
        presentacion: string | null
        cantidad: number | null
        litros: number | null
        lote: string | null
        descripcion: string | null
        operaria_1: Uuid | null
        operaria_2: Uuid | null
        listo: boolean
        inicio: Ts | null
        min_efectivos: number | null
        corriendo: boolean
        created_at: Ts
        fin: Ts | null
        fabricacion_id: Uuid | null
        litros_restantes: number | null
        producto_tipo: TipoProducto | null
        operarias: OperariaEnOrden[]
        etiqueta: string | null
        control_intento: number | null
        control_rechazo: string | null
        lote_doc: string | null
        granel_id: Uuid | null
        origen: 'formula' | 'stock' | null
        /** litros_equiv de la presentación de la orden (kg/L por unidad); null sin presentación. */
        peso_presentacion: number | null
        /** Posición en la cola (solo fabricaciones; menor = antes). */
        orden_cola: number | null
        /** Fabricación marcada «Prioridad alta» al crearla. */
        prioritaria: boolean
        /** Vencimiento efectivo (046): envasado = el del granel o, sin él, el propio. */
        vencimiento: string | null
        /** Operarias esperando en la orden (047); [] en fabricaciones. */
        asignadas: { empleado_id: Uuid; nombre: string; ocupada_en: string | null }[] | null
        /** Fabricación en cola cuyo tanque todavía ocupa otra (061): no se puede iniciar. */
        tanque_ocupado: boolean
      }>
      v_etiquetados: Vista<{
        id: Uuid
        estado: 'cola' | 'activo' | 'pausado' | 'finalizado'
        origen_entidad: 'envasado' | 'fraccionado'
        origen_id: Uuid
        etiqueta: string
        producto: string | null
        color: string | null
        presentacion: string | null
        /** Lote de la orden de origen (lote_doc ?? lote). */
        lote: string | null
        cantidad: number
        /** Unidades hechas: suma de la cantidad efectiva de las participaciones cerradas. */
        hecho: number
        inicio: Ts | null
        fin: Ts | null
        created_at: Ts
        min_efectivos: number | null
        corriendo: boolean
        operarias: OperariaEnOrden[]
        asignadas: { empleado_id: Uuid; nombre: string; ocupada_en: string | null }[]
        participaciones: Participacion[]
      }>
      v_tareas: Vista<{
        entidad: EntidadEvento
        id: Uuid
        estado: EstadoFabricacion | EstadoTarea
        producto: string | null
        color: string | null
        tanque_codigo: string | null
        presentacion: string | null
        cantidad: number | null
        litros: number | null
        lote: string | null
        descripcion: string | null
        operaria_1: Uuid | null
        operaria_2: Uuid | null
        listo: boolean
        inicio: Ts | null
        min_efectivos: number | null
        corriendo: boolean
        created_at: Ts
        mp_total: number
        mp_completas: number
        producto_tipo: TipoProducto | null
        operarias: OperariaEnOrden[]
        etiqueta: string | null
        vencimiento: string | null
        control_intento: number | null
        control_rechazo: string | null
        lote_doc: string | null
        consumibles_total: number
        consumibles_con_lote: number
        /** Plazo del producto (meses); null = sin plazo: la tablet pide la fecha. */
        vida_util_meses: number | null
        /** Posición en la cola (solo fabricaciones; menor = antes): la tablet sigue el orden del panel. */
        orden_cola: number | null
        prioritaria: boolean
        /** Fabricación en cola cuyo tanque todavía ocupa otra (061): no se puede iniciar. */
        tanque_ocupado: boolean
      }>
      v_historial: Vista<{
        /** 'etiquetado' desde la 058: el etiquetado como orden propia (sin litros; lote/producto de su origen). */
        entidad: EntidadEvento | 'etiquetado'
        id: Uuid
        estado: EstadoFabricacion | EstadoTarea
        producto: string | null
        color: string | null
        tanque_codigo: string | null
        presentacion: string | null
        cantidad: number | null
        litros: number | null
        litros_equiv: number | null
        lote: string | null
        descripcion: string | null
        operaria_1: Uuid | null
        operaria_1_nombre: string | null
        operaria_2: Uuid | null
        operaria_2_nombre: string | null
        inicio: Ts | null
        fin: Ts | null
        created_at: Ts
        min_brutos: number | null
        min_pausa: number | null
        min_efectivos: number | null
        dia: string
        participaciones: Participacion[]
        etiqueta: string | null
        controles: ControlHistorial[]
        lote_doc: string | null
        consumibles: ConsumibleHistorial[]
        origen: 'formula' | 'stock' | null
        /** Quién anotó la acción cuando no fue la operaria misma (la encargada); null = ella misma. */
        registro: string | null
        producto_tipo: TipoProducto | null
        documento_id: Uuid | null
        documento_bloque: number | null
        /** Solo fabricaciones: quién verificó el tanque limpio y cuándo (034). */
        tanque_limpio_nombre: string | null
        tanque_limpio_at: Ts | null
        /** Cada pausa: de 'pausar' al próximo reanudar/finalizar/cancelar; hasta null si sigue pausada (058). */
        /** motivo: el de pausar una fabricación (064). */
        pausas: { desde: Ts; hasta: Ts | null; motivo?: string | null }[]
      }>
      v_tiempos_estandar: Vista<{
        entidad: 'fabricacion' | 'envasado'
        clave: string
        velocidad: number
        muestras: number
        litros_hora_std: number | null
      }>
      v_tiempos_efectivos: Vista<{
        entidad: EntidadEvento
        entidad_id: Uuid
        inicio: Ts
        fin: Ts | null
        min_brutos: number
        min_pausa: number
        min_efectivos: number
      }>
    }
    Functions: {
      accion: {
        Args: {
          p_entidad: EntidadAccion
          p_id: Uuid
          p_accion: 'iniciar' | 'sumarse' | 'salir' | 'pausar' | 'reanudar' | 'finalizar' | 'cancelar'
          p_empleado_id?: Uuid
          p_pin?: string
          p_cantidades?: { empleado_id: Uuid; cantidad: number; unidad: 'L' | 'kg' }[]
          p_registra?: Uuid
          p_motivo?: string
        }
        Returns: Json
      }
      corregir_cantidad: {
        Args: { p_participacion_id: Uuid; p_cantidad: number; p_unidad?: 'L' | 'kg' }
        Returns: Json
      }
      drive_puede: { Args: never; Returns: boolean }
      drive_tomar: { Args: never; Returns: Json }
      drive_listo: { Args: { p_id: Uuid; p_version: number; p_drive_id: string; p_url: string }; Returns: Json }
      drive_fallo: { Args: { p_id: Uuid; p_error: string }; Returns: Json }
      drive_reintentar: { Args: { p_id: Uuid }; Returns: Json }
      declarar_macrosoft: { Args: { p_tipo: string; p_ids: Uuid[] }; Returns: Json }
      asignar_en_espera: {
        Args: { p_entidad: string; p_id: Uuid; p_empleados: Uuid[]; p_registra?: Uuid }
        Returns: Json
      }
      quitar_asignacion: {
        Args: { p_empleado: Uuid; p_registra?: Uuid; p_entidad?: string }
        Returns: Json
      }
      set_vencimiento: {
        Args: { p_fab_id: Uuid; p_fecha: string; p_empleado_id?: Uuid }
        Returns: Json
      }
      set_vencimiento_orden: {
        Args: { p_entidad: EntidadEvento; p_id: Uuid; p_fecha: string; p_empleado_id?: Uuid; p_registra?: Uuid }
        Returns: Json
      }
      registrar_control: {
        Args: {
          p_fab_id: Uuid
          p_ph: number | null
          p_densidad: number | null
          p_perfume_ok: boolean | null
          p_perfume_comentario: string
          p_visual_ok: boolean | null
          p_visual_comentario: string
          p_observaciones: string
          p_resultado: 'aprobado' | 'rechazado'
          p_firmante?: Uuid
          p_registra?: Uuid
          p_viscosidad?: number | null
          p_con_parametros?: boolean
          p_vencimiento?: string
        }
        Returns: Json
      }
      listar_liberadoras: { Args: never; Returns: { id: Uuid; nombre: string }[] }
      set_pin: { Args: { p_empleado_id: Uuid; p_pin: string }; Returns: undefined }
      verificar_pin: { Args: { p_empleado_id: Uuid; p_pin: string }; Returns: Json }
      crear_fabricacion_formula: {
        Args: {
          p_fab: {
            tanque_id: Uuid
            producto_id: Uuid
            litros: number
            lote: string
            vencimiento: string
            fecha_formula: string
            operaria_id: Uuid | null
            codigo_producto: string
          }
          p_mp: { codigo: string; descripcion: string; cantidad: number }[]
        }
        Returns: Json
      }
      cargar_mp: {
        Args: {
          p_mp_id: Uuid
          p_lote: string
          p_pesado: boolean
          p_empleado_id?: Uuid
          p_pin?: string
        }
        Returns: Json
      }
      asignar_tanque: {
        Args: { p_fab_id: Uuid; p_tanque_id: Uuid | null; p_empleado_id?: Uuid }
        Returns: Json
      }
      ordenar_cola: {
        Args: { p_ids: Uuid[] }
        Returns: Json
      }
      verificar_tanque_limpio: {
        Args: { p_fab: Uuid; p_empleado: Uuid }
        Returns: Json
      }
      /** Borra los envasados sin iniciar de un lote que se pasa del granel (036). Admin o encargada. */
      enviar_parametros: {
        Args: {
          p_fab_id: Uuid
          p_ph: number | null
          p_densidad: number | null
          p_perfume_ok: boolean | null
          p_perfume_comentario: string
          p_visual_ok: boolean | null
          p_visual_comentario: string
          p_observaciones: string
          p_viscosidad: number | null
          p_con_parametros: boolean
          p_empleado: Uuid | null
        }
        Returns: Json
      }
      declarar_pallet: {
        Args: { p_entidad: string; p_id: Uuid; p_unidades: number; p_registra?: Uuid; p_empleado?: Uuid; p_pallet?: Uuid }
        Returns: Json
      }
      adjudicar_pallet: {
        Args: { p_id: Uuid; p_empleado: Uuid; p_registra?: Uuid }
        Returns: Json
      }
      cargar_aporte: {
        Args: { p_id: Uuid; p_abierto: Uuid; p_entidad: string; p_entidad_id: Uuid; p_unidades: number; p_empleado?: Uuid; p_registra?: Uuid }
        Returns: Json
      }
      cerrar_pallet_abierto: {
        Args: { p_id: Uuid; p_registra?: Uuid }
        Returns: Json
      }
      editar_aporte: {
        Args: { p_id: Uuid; p_unidades: number; p_registra?: Uuid }
        Returns: Json
      }
      borrar_aporte: {
        Args: { p_id: Uuid; p_registra?: Uuid }
        Returns: Json
      }
      retirar_pallet: {
        Args: { p_id: Uuid; p_registra?: Uuid }
        Returns: Json
      }
      editar_pallet: {
        Args: { p_id: Uuid; p_unidades: number; p_registra?: Uuid }
        Returns: Json
      }
      borrar_pallet: {
        Args: { p_id: Uuid; p_registra?: Uuid }
        Returns: Json
      }
      registrar_sobrante_merma: {
        Args: { p_entidad: string; p_id: Uuid; p_tipo: string; p_renglones: Json; p_registra?: Uuid }
        Returns: Json
      }
      editar_sobrante_merma: {
        Args: { p_id: Uuid; p_unidades: number }
        Returns: Json
      }
      borrar_sobrante_merma: {
        Args: { p_id: Uuid }
        Returns: Json
      }
      guardar_articulo: {
        Args: {
          p_codigo: string
          p_descripcion: string
          p_presentacion: string | null
          p_contenido: number | null
          p_producto_base: string | null
          p_activo: boolean
          p_registra?: Uuid
        }
        Returns: Json
      }
      guardar_consumibles: {
        Args: { p_articulo: string; p_consumibles: Json; p_registra?: Uuid }
        Returns: Json
      }
      agregar_mp: {
        Args: { p_fab: Uuid; p_codigo: string; p_descripcion: string; p_cantidad: number }
        Returns: Json
      }
      quitar_mp: {
        Args: { p_id: Uuid }
        Returns: Json
      }
      guardar_firma: {
        Args: { p_perfil: Uuid | null; p_empleado: Uuid | null; p_nombre: string; p_archivo: string }
        Returns: Json
      }
      quitar_firma: {
        Args: { p_id: Uuid }
        Returns: Json
      }
      borrar_envasados_excedidos: {
        Args: { p_entidad: string; p_id: Uuid; p_registra?: Uuid }
        Returns: Json
      }
      /** Notificaciones push (035): registra / quita este dispositivo del usuario (panel o encargada). */
      guardar_suscripcion: {
        Args: { p_endpoint: string; p_p256dh: string; p_auth: string; p_dispositivo?: string }
        Returns: undefined
      }
      quitar_suscripcion: {
        Args: { p_endpoint: string }
        Returns: undefined
      }
      crear_granel_stock: {
        Args: { p_tanque_id: Uuid; p_producto_id: Uuid; p_litros: number; p_lote: string }
        Returns: Json
      }
      crear_envasado_documento: {
        Args: {
          p_env: {
            fabricacion_id: Uuid | null
            granel_id: Uuid | null
            presentacion_id: Uuid
            cantidad: number
            lote: string
            codigo: string
            descripcion: string
            litros_granel: number | null
            etiqueta_id: Uuid | null
          }
          p_consumibles?: { codigo: string; descripcion: string; cantidad: number }[]
        }
        Returns: Json
      }
      crear_fraccionado_documento: {
        Args: {
          p_frac: {
            producto_id: Uuid | null
            presentacion_id: Uuid | null
            cantidad: number
            lote: string
            codigo: string
            descripcion: string
            etiqueta_id: Uuid | null
          }
          p_consumibles?: { codigo: string; descripcion: string; cantidad: number }[]
        }
        Returns: Json
      }
      cargar_consumible: {
        Args: { p_id: Uuid; p_lote: string; p_empleado_id?: Uuid; p_registra?: Uuid }
        Returns: Json
      }
      pausa_general: {
        Args: { p_cantidades: { entidad: EntidadEvento; entidad_id: Uuid; empleado_id: Uuid; cantidad: number; unidad: 'L' | 'kg' }[]; p_sin_cantidad?: Uuid[] }
        Returns: Json
      }
      arranque_general: {
        Args: { p_ordenes: { entidad: EntidadEvento; entidad_id: Uuid; empleados: Uuid[] }[] }
        Returns: Json
      }
      listar_usuarios: {
        Args: never
        Returns: {
          id: Uuid
          email: string | null
          nombre: string | null
          rol: string
          rol_produccion: 'panel' | 'planta' | 'encargada' | null
          activo: boolean
        }[]
      }
      set_rol_usuario: { Args: { p_usuario: Uuid; p_rol: 'panel' | 'planta' | 'encargada' | null }; Returns: undefined }
      es_panel: { Args: never; Returns: boolean }
      es_planta: { Args: never; Returns: boolean }
    }
    Enums: { [_ in never]: never }
    CompositeTypes: { [_ in never]: never }
  }
}
