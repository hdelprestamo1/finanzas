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

/** Copia de la carpeta que el ordenador YA ha fusionado con sus datos. */
export interface CopiaFusionada {
  nombre: string
  dispositivo: string
  creado: string
}

/**
 * Copias del móvil que sobran en la carpeta: todas menos la más reciente. OneDrive no
 * reemplaza el archivo al guardar desde el iPhone, crea «finanzas-movil 1», «… 2», etc.
 * Solo se le pasan copias ya fusionadas, y solo salen las que tienen nombre de copia del
 * móvil: si alguien ha renombrado una para conservarla, no se toca.
 */
export function copiasSobrantes(fusionadas: readonly CopiaFusionada[]): string[] {
  const delMovil = fusionadas
    .filter((c) => c.dispositivo === 'movil' && /^finanzas-movil[^/\\]*\.finanzas$/i.test(c.nombre))
    .filter((c) => !Number.isNaN(Date.parse(c.creado)))
    .sort((a, b) => Date.parse(b.creado) - Date.parse(a.creado))
  return delMovil.slice(1).map((c) => c.nombre)
}
