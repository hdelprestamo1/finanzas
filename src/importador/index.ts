// Punto de entrada del importador. Interfaz común de "fuente de movimientos"
// (§15) para poder añadir otras fuentes en el futuro sin tocar las pantallas.

import { leerHoja, type Fila } from './leerHoja'
import { parsearFilasKutxabank, type ExtractoLeido } from './kutxabank'
import { esFormatoFechaContable, parsearFilasFechaContable } from './fechaContable'

export interface FuenteMovimientos {
  nombre: string
  /** Valor para el atributo `accept` del selector de archivos. */
  extensiones: string
  leer(datos: ArrayBuffer, nombreArchivo: string): Promise<ExtractoLeido>
}

/**
 * Excel de movimientos del banco. El formato se reconoce por la fila de cabeceras:
 * Kutxabank («fecha, concepto, fecha valor, importe, saldo») u otro banco
 * («Fecha contable, Fecha valor, Descripción, Importe, Saldo»).
 */
export const extractoBancario: FuenteMovimientos = {
  nombre: 'Extracto del banco (Excel)',
  extensiones: '.xls,.xlsx,.csv',
  async leer(datos, nombreArchivo) {
    return parsearExtracto(await leerHoja(datos, nombreArchivo))
  },
}

export function parsearExtracto(filas: Fila[]): ExtractoLeido {
  return esFormatoFechaContable(filas) ? parsearFilasFechaContable(filas) : parsearFilasKutxabank(filas)
}

export { ErrorImportacion } from './kutxabank'
export type { ExtractoLeido, MovimientoLeido } from './kutxabank'
export { preverImportacion, aplicarImportacion } from './fusionar'
export type { PrevisionImportacion, FilaPrevia } from './fusionar'
