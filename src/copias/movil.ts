// Sincronización desde el móvil: reglas puras (nombre del archivo y cuándo avisar).

/** Nombre fijo de la copia de un dispositivo en la carpeta común: se reemplaza, no se acumula. */
export const nombreCopiaFija = (dispositivo: string): string => `finanzas-${dispositivo}.finanzas`

export const HORAS_AVISO_SINCRONIZAR = 24

/**
 * ¿Toca recordar que hay que sincronizar? Solo a quien ya lo ha hecho alguna vez: quien usa
 * la app en un único dispositivo no tiene nada que sincronizar.
 */
export function sincronizacionPendiente(ultima: string | null | undefined, ahora = Date.now()): boolean {
  if (!ultima) return false
  return ahora - new Date(ultima).getTime() >= HORAS_AVISO_SINCRONIZAR * 3_600_000
}
