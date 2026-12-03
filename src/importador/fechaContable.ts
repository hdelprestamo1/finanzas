// Segundo formato de banco: Excel con una tabla de movimientos de columnas
// «Fecha contable · Fecha valor · Descripción · Importe · Saldo · Divisa», del más
// reciente al más antiguo. Encima puede llevar el título de la cuenta, una tabla de
// «Movimientos pendientes» (sin saldo: se ignora, entran en un extracto posterior) y los
// filtros usados al descargarlo. Función pura y testeada.

import { normalizar } from '../utilidades/texto'
import type { Celda, Fila } from './leerHoja'
import {
  ErrorImportacion,
  construirExtracto,
  leerCentimos,
  leerFecha,
  type ExtractoLeido,
  type MovimientoLeido,
} from './kutxabank'

const CABECERAS = ['FECHA CONTABLE', 'FECHA VALOR', 'DESCRIPCION', 'IMPORTE', 'SALDO'] as const
const FILAS_BUSQUEDA_CABECERA = 60

type Columnas = Record<(typeof CABECERAS)[number], number>

function buscarCabecera(filas: Fila[]): { fila: number; columnas: Columnas } | null {
  const limite = Math.min(filas.length, FILAS_BUSQUEDA_CABECERA)
  for (let i = 0; i < limite; i++) {
    const textos = (filas[i] ?? []).map((c) => (typeof c === 'string' ? normalizar(c) : ''))
    const columnas = {} as Columnas
    if (CABECERAS.every((nombre) => (columnas[nombre] = textos.indexOf(nombre)) >= 0)) {
      return { fila: i, columnas }
    }
  }
  return null
}

/** ¿Las filas son de este formato? (lo decide la fila de cabeceras). */
export function esFormatoFechaContable(filas: Fila[]): boolean {
  return buscarCabecera(filas) !== null
}

export function parsearFilasFechaContable(filas: Fila[]): ExtractoLeido {
  const cabecera = buscarCabecera(filas)
  if (!cabecera) throw new ErrorImportacion('No se encuentran las columnas del extracto.')
  const { fila: filaCabecera, columnas } = cabecera

  const leidos: MovimientoLeido[] = []
  for (let i = filaCabecera + 1; i < filas.length; i++) {
    const fila = filas[i] ?? []
    if (Object.values(columnas).every((c) => vacia(fila[c]))) {
      if (leidos.length > 0) break
      continue
    }
    leidos.push(leerMovimiento(fila, columnas, i + 1))
  }
  return construirExtracto(enOrdenCronologico(leidos))
}

function vacia(v: Celda | undefined): boolean {
  return v === null || v === undefined || (typeof v === 'string' && v.trim() === '')
}

/**
 * Este banco lista del más reciente al más antiguo; la app trabaja al revés. Se decide por
 * las fechas y, si todas son del mismo día, por cuál de los dos órdenes cuadra el saldo.
 */
function enOrdenCronologico(m: MovimientoLeido[]): MovimientoLeido[] {
  if (m.length < 2) return m
  const primera = m[0]!.fecha
  const ultima = m[m.length - 1]!.fecha
  if (primera !== ultima) return primera > ultima ? [...m].reverse() : m
  const cuadra = (lista: MovimientoLeido[]) =>
    lista.every((x, i) => i === 0 || lista[i - 1]!.saldo + x.importe === x.saldo)
  return cuadra(m) ? m : [...m].reverse()
}

function leerMovimiento(fila: Fila, columnas: Columnas, numeroFila: number): MovimientoLeido {
  const error = (campo: string, valor: Celda | undefined) =>
    new ErrorImportacion(
      `No se entiende ${campo} de la fila ${numeroFila} («${String(valor ?? '')}»). No se ha importado nada.`,
    )
  const fecha = leerFecha(fila[columnas['FECHA CONTABLE']])
  if (!fecha) throw error('la fecha', fila[columnas['FECHA CONTABLE']])
  const fechaValor = leerFecha(fila[columnas['FECHA VALOR']])
  if (!fechaValor) throw error('la fecha valor', fila[columnas['FECHA VALOR']])
  const importe = leerCentimos(fila[columnas.IMPORTE])
  if (importe === null) throw error('el importe', fila[columnas.IMPORTE])
  const saldo = leerCentimos(fila[columnas.SALDO])
  if (saldo === null) throw error('el saldo', fila[columnas.SALDO])
  const concepto = String(fila[columnas.DESCRIPCION] ?? '').trim()

  return {
    fecha,
    fechaValor,
    importe,
    saldo,
    concepto,
    fila: numeroFila,
    ...clasificarFechaContable(concepto, importe),
  }
}

type Clasificacion = Pick<
  MovimientoLeido,
  'tipo' | 'comercio' | 'textoLibre' | 'nombreEnConcepto' | 'reconocido'
>

/**
 * Tipo según el inicio de la descripción (el banco la corta a 30 caracteres):
 *   PAGO BIZUM DE <nombre>  → Bizum recibido de esa persona
 *   PAGO BIZUM A <nombre>   → Bizum enviado a esa persona
 *   TRANS /<nombre>, TRANS INM/<nombre> → transferencia (inmediata) con el nombre
 *   DEVOLUCION …            → devolución
 *   resto con importe < 0   → compra con tarjeta (la descripción es el comercio)
 */
export function clasificarFechaContable(concepto: string, importe: number): Clasificacion {
  const texto = concepto.replace(/\s+/g, ' ').trim()
  const bizum = /^PAGO BIZUM (?:DE|A)\s+(.*)$/i.exec(texto)
  if (bizum) {
    const nombre = bizum[1]!.trim()
    return { tipo: 'bizum', textoLibre: null, ...conNombre(nombre), reconocido: true }
  }
  const trans = /^TRANS(?:F(?:ERENCIA)?)?\.?(?:\s+INM)?\s*\/\s*(.*)$/i.exec(texto)
  if (trans) {
    return { tipo: 'transferencia', textoLibre: null, ...conNombre(trans[1]!.trim()), reconocido: true }
  }
  if (/^DEVOLUCION\b/i.test(texto)) {
    const comercio = texto.replace(/^DEVOLUCION\S*\s*/i, '').trim()
    return { tipo: 'devolucion', ...(comercio ? { comercio: limpiarComercio(comercio) } : {}), reconocido: true }
  }
  if (importe < 0) {
    return { tipo: 'tarjeta', comercio: limpiarComercio(texto), reconocido: true }
  }
  return { tipo: 'otro', reconocido: false }
}

function conNombre(nombre: string): { nombreEnConcepto?: string } {
  return nombre ? { nombreEnConcepto: normalizar(nombre) } : {}
}

/** Quita la fecha que algunos comercios llevan pegada al final («DIA 14195   01/12/26»). */
function limpiarComercio(texto: string): string {
  return texto.replace(/\s*\d{2}\/\d{2}\/\d{2,4}$/, '').trim() || texto
}
