import type { Database } from '../../lib/database.types'
import type { RolPersona } from '../../domain/roles'
import { db, supabase } from '../../lib/supabase'

export type Funcionario = Database['core']['Tables']['funcionarios']['Row']
export type OperariaConfig = { empleado_id: string; categoria: string | null; color_avatar: string | null; activo: boolean; rol: RolPersona }
export type UsuarioFila = Database['produccion']['Functions']['listar_usuarios']['Returns'][number]

async function datos<T>(consulta: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await consulta
  if (error) throw error
  return data as T
}

export const listarFuncionarios = () =>
  datos<Funcionario[]>(
    supabase.schema('core').from('funcionarios').select('id, nombre, foto_url, sector, estado').neq('estado', 'baja').order('nombre'),
  )

export const listarOperarias = () =>
  datos<OperariaConfig[]>(db.from('operarias').select('empleado_id, categoria, color_avatar, activo, rol'))

// La tablet no pide PIN (migración 013): el alta es solo la fila.
export async function altaOperaria(o: { empleado_id: string; categoria: string; color_avatar: string; rol: RolPersona }): Promise<{ error: unknown }> {
  const { error } = await db.from('operarias').insert({ ...o, activo: true })
  return { error }
}

export async function cambiarActiva(empleadoId: string, activo: boolean): Promise<{ error: unknown }> {
  const { error } = await db.from('operarias').update({ activo }).eq('empleado_id', empleadoId)
  return { error }
}

export async function cambiarRol(empleadoId: string, rol: RolPersona): Promise<{ error: unknown }> {
  const { error } = await db.from('operarias').update({ rol }).eq('empleado_id', empleadoId)
  return { error }
}

export async function editarOperaria(
  empleadoId: string,
  cambios: { categoria: string | null; color_avatar: string },
): Promise<{ error: unknown }> {
  const { error } = await db.from('operarias').update(cambios).eq('empleado_id', empleadoId)
  return { error }
}

// Si tiene trabajo registrado (participaciones, MP, consumibles…) la FK lo impide (23503): el
// historial necesita su fila para mostrar el nombre. En ese caso se desactiva en vez de quitarla.
export async function quitarOperaria(empleadoId: string): Promise<{ error: unknown }> {
  const { error } = await db.from('operarias').delete().eq('empleado_id', empleadoId)
  return { error }
}

export const listarUsuarios =() => datos<UsuarioFila[]>(db.rpc('listar_usuarios'))

export async function setRol(usuario: string, rol: 'panel' | 'planta' | 'encargada' | null): Promise<{ error: unknown }> {
  const { error } = await db.rpc('set_rol_usuario', { p_usuario: usuario, p_rol: rol })
  return { error }
}
