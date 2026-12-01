import { createContext } from 'preact'
import { useContext } from 'preact/hooks'
import type { EstadoApp } from './tipos'
import type { ArchivoCopia } from '../seguridad/boveda'

/** Copia ya descifrada, lista para fusionar o reemplazar. */
export interface CopiaAbierta {
  archivo: ArchivoCopia
  estado: EstadoApp
}

export interface ResultadoFusion {
  movimientos: number
  deudas: number
  pagos: number
  personas: number
}

/** Lo que las pantallas pueden usar mientras la app está desbloqueada. */
export interface ContextoApp {
  estado: EstadoApp
  /** Aumenta con cada cambio hecho por el usuario (no con fusiones). */
  cambios: number
  /** Aplica un cambio al estado, lo sella con la hora (para sincronizar), lo cifra y lo guarda. */
  actualizar(cambio: (estado: EstadoApp) => EstadoApp): Promise<void>
  bloquear(): void
  cambiarContrasena(actual: string, nueva: string): Promise<void>
  borrarTodo(): Promise<void>
  copias: {
    /** Copia cifrada de todos los datos (marca la fecha de última copia). */
    exportar(): Promise<{ nombre: string; texto: string }>
    /** Texto de la copia sin marcar la fecha (para la sincronización automática). */
    cifrar(): Promise<string>
    /**
     * Descifra un archivo .finanzas. Sin contraseña, solo si usa la misma clave que este
     * dispositivo (lanza NecesitaContrasena si no). Con contraseña, además unifica la clave.
     */
    abrir(texto: string, contrasena?: string): Promise<CopiaAbierta>
    fusionar(copia: CopiaAbierta): Promise<ResultadoFusion>
    reemplazar(copia: CopiaAbierta): Promise<void>
    marcarCopia(fecha: string): Promise<void>
  }
}

export const Contexto = createContext<ContextoApp | null>(null)

export function useApp(): ContextoApp {
  const contexto = useContext(Contexto)
  if (!contexto) throw new Error('useApp() fuera de una sesión desbloqueada')
  return contexto
}

/** "movil" u "ordenador": va en el nombre y en la cabecera de las copias. */
export function tipoDispositivo(): string {
  return /iPhone|iPad|iPod|Android/i.test(navigator.userAgent) ? 'movil' : 'ordenador'
}
