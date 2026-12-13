// Generador DETERMINISTA de extractos inventados para los tests de caracterización.
// Misma semilla → mismos movimientos siempre. Ningún dato es real: comercios, nombres y
// textos son ficticios.

import type { Fila } from '../../src/importador/leerHoja'

/** PRNG mulberry32: rápido y reproducible. */
export function aleatorio(semilla: number): () => number {
  let a = semilla >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

export interface MovimientoBruto {
  fecha: string // aaaa-mm-dd
  fechaValor: string
  concepto: string // formato Kutxabank
  descripcion: string // formato «Fecha contable»
  importe: number // céntimos
  saldo: number // céntimos
}

const COMERCIOS = [
  'SUPERMERCADO INVENTADO', 'RESTAURANTE PRUEBA', 'GASOLINERA FICTICIA', 'CINE DE MENTIRA',
  'FARMACIA SIMULADA', 'TIENDA ROPA FALSA', 'GIMNASIO EJEMPLO', 'LIBRERIA INVENTADA',
]
const TEXTOS_BIZUM = ['cena', 'cervezas', 'pizza', 'gracias', 'Envio de dinero con Bizum', 'regalo', 'entradas cine']
const NOMBRES = ['ANA PRUEBA', 'PABLO PRUEBA', 'LUCIA PRUEBA', 'LUIS FICTICIO']
const SUSCRIPCIONES = ['STREAMING FICTICIO', 'NUBE DE PRUEBA', 'MUSICA INVENTADA']

const iso = (d: Date) => d.toISOString().slice(0, 10)
const ddmmaaaa = (f: string) => `${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)}`

/**
 * Movimientos en orden cronológico entre dos fechas, con saldos encadenados.
 * Incluye días con varios movimientos y movimientos idénticos el mismo día.
 */
export function generarMovimientos(semilla: number, desde = '2025-01-01', hasta = '2026-11-30'): MovimientoBruto[] {
  const r = aleatorio(semilla)
  const entre = (a: number, b: number) => a + Math.floor(r() * (b - a + 1))
  const elegir = <T>(lista: readonly T[]) => lista[Math.floor(r() * lista.length)]!
  const lista: MovimientoBruto[] = []
  let saldo = 150_000
  const empujar = (fecha: string, concepto: string, descripcion: string, importe: number) => {
    saldo += importe
    const valor = r() < 0.15 ? iso(new Date(Date.parse(fecha) + 86_400_000)) : fecha
    lista.push({ fecha, fechaValor: valor, concepto, descripcion, importe, saldo })
  }

  for (let t = Date.parse(desde); t <= Date.parse(hasta); t += 86_400_000) {
    const fecha = iso(new Date(t))
    const dia = Number(fecha.slice(8, 10))
    if (dia === 28) empujar(fecha, 'OP.NET NOMINA EMPRESA FICTICIA', 'TRANS /EMPRESA FICTICIA SL', 210_000)
    if (dia === 3) empujar(fecha, elegir(SUSCRIPCIONES), elegir(SUSCRIPCIONES), -entre(499, 1599))
    const n = r() < 0.35 ? 0 : entre(1, 3)
    for (let i = 0; i < n; i++) {
      const tirada = r()
      if (tirada < 0.55) {
        const c = elegir(COMERCIOS)
        const importe = -entre(150, 9000)
        empujar(fecha, `COMPRA T.C. ${c}`, c, importe)
        if (r() < 0.04) empujar(fecha, `COMPRA T.C. ${c}`, c, importe) // repetido el mismo día
      } else if (tirada < 0.7) {
        const texto = elegir(TEXTOS_BIZUM)
        empujar(fecha, `ENVIO BIZUM ${texto}`, `PAGO BIZUM DE ${elegir(NOMBRES)}`, entre(300, 4000))
      } else if (tirada < 0.82) {
        const texto = elegir(TEXTOS_BIZUM)
        empujar(fecha, `ENVIO BIZUM ${texto}`, `PAGO BIZUM A ${elegir(NOMBRES)}`, -entre(300, 4000))
      } else if (tirada < 0.88) {
        empujar(fecha, 'TRANSF. 0049 0001', `TRANS INM/${elegir(NOMBRES)}`, -entre(2000, 30000))
      } else if (tirada < 0.93) {
        const c = elegir(COMERCIOS)
        empujar(fecha, `DEVOLUCION T.P.V. ${c}`, `DEVOLUCION ${c}`, entre(150, 5000))
      } else {
        empujar(fecha, 'CARGO PRESTAMO FICTICIO', 'CARGO PRESTAMO FICTICIO', -entre(10000, 20000))
      }
    }
  }
  return lista
}

/** Filas como las del Excel de Kutxabank (cabecera tras unas filas de título; orden cronológico). */
export function filasKutxabank(movimientos: readonly MovimientoBruto[]): Fila[] {
  return [
    ['Extracto de movimientos (inventado)', null, null, null, null],
    [null, null, null, null, null],
    ['Fecha', 'Concepto', 'Fecha valor', 'Importe', 'Saldo'],
    ...movimientos.map((m): Fila => [
      ddmmaaaa(m.fecha),
      m.concepto,
      ddmmaaaa(m.fechaValor),
      m.importe / 100,
      m.saldo / 100,
    ]),
  ]
}

/** Filas del formato «Fecha contable, …» (del más reciente al más antiguo). */
export function filasFechaContable(movimientos: readonly MovimientoBruto[]): Fila[] {
  return [
    ['Cuenta de prueba ES00 0000 0000 0000', null, null, null, null, null],
    [null, null, null, null, null, null],
    ['Fecha contable', 'Fecha valor', 'Descripción', 'Importe', 'Saldo', 'Divisa'],
    ...[...movimientos].reverse().map((m): Fila => [
      ddmmaaaa(m.fecha),
      ddmmaaaa(m.fechaValor),
      m.descripcion,
      m.importe / 100,
      m.saldo / 100,
      'EUR',
    ]),
  ]
}
