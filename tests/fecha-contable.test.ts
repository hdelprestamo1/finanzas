import { readFileSync } from 'node:fs'
import { beforeAll, describe, expect, it } from 'vitest'
import { leerHoja, type Fila } from '../src/importador/leerHoja'
import { clasificarFechaContable, esFormatoFechaContable } from '../src/importador/fechaContable'
import { parsearExtracto } from '../src/importador'
import { ErrorImportacion, type ExtractoLeido } from '../src/importador/kutxabank'

async function leer(nombre: string): Promise<Fila[]> {
  const b = readFileSync(new URL(`./fixtures/${nombre}`, import.meta.url))
  return leerHoja(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), nombre)
}

describe('extracto «Fecha contable / Descripción» (datos inventados)', () => {
  let extracto: ExtractoLeido

  beforeAll(async () => {
    extracto = parsearExtracto(await leer('extracto-fecha-contable.xlsx'))
  })

  it('ignora los pendientes y ordena del más antiguo al más reciente', () => {
    expect(extracto.movimientos).toHaveLength(8)
    expect(extracto.movimientos[0]!.concepto).toBe('TRANS /ANA PRUEBA EJEMPLO')
    expect(extracto.movimientos.at(-1)!.fecha).toBe('2026-11-06')
    expect(extracto.saldoInicial).toBe(100000)
    expect(extracto.saldoFinal).toBe(117605)
    expect(extracto.periodoDesde).toBe('2026-11-02')
    expect(extracto.periodoHasta).toBe('2026-11-06')
  })

  it('fecha contable y fecha valor por separado', () => {
    const uber = extracto.movimientos.find((m) => m.concepto.startsWith('UBER'))!
    expect(uber.fecha).toBe('2026-11-03')
    expect(uber.fechaValor).toBe('2026-11-01')
  })

  it('todos los tipos reconocidos', () => {
    expect(extracto.movimientos.every((m) => m.reconocido)).toBe(true)
    expect(extracto.movimientos.map((m) => m.tipo)).toEqual([
      'transferencia', 'tarjeta', 'tarjeta', 'bizum', 'bizum', 'transferencia', 'tarjeta', 'bizum',
    ])
  })

  it('el Kutxabank sigue leyéndose con el mismo punto de entrada', async () => {
    const filas = await leer('extracto-ejemplo.xls')
    expect(esFormatoFechaContable(filas)).toBe(false)
    expect(parsearExtracto(filas).movimientos).toHaveLength(24)
  })
})

describe('clasificarFechaContable', () => {
  it('Bizum recibido y enviado: el nombre va a nombreEnConcepto', () => {
    expect(clasificarFechaContable('PAGO BIZUM DE MARTA  DEMO LOPE', 750)).toEqual({
      tipo: 'bizum', textoLibre: null, nombreEnConcepto: 'MARTA DEMO LOPE', reconocido: true,
    })
    expect(clasificarFechaContable('PAGO BIZUM A Luis Ficticio', -1200)).toMatchObject({
      tipo: 'bizum', nombreEnConcepto: 'LUIS FICTICIO',
    })
  })

  it('transferencias normales e inmediatas', () => {
    expect(clasificarFechaContable('TRANS /ANA PRUEBA', 100)).toMatchObject({
      tipo: 'transferencia', nombreEnConcepto: 'ANA PRUEBA',
    })
    expect(clasificarFechaContable('TRANS INM/PEDRO PRUEBA', 100)).toMatchObject({
      tipo: 'transferencia', nombreEnConcepto: 'PEDRO PRUEBA',
    })
  })

  it('compras: el comercio sin la fecha pegada ni espacios dobles', () => {
    expect(clasificarFechaContable('DIA 12345            07/11/26', -1230)).toMatchObject({
      tipo: 'tarjeta', comercio: 'DIA 12345',
    })
    expect(clasificarFechaContable('UBER   *TRIP', -660)).toMatchObject({ comercio: 'UBER *TRIP' })
  })

  it('ingresos desconocidos se marcan como no reconocidos', () => {
    expect(clasificarFechaContable('ABONO RARO', 500)).toEqual({ tipo: 'otro', reconocido: false })
  })
})

describe('errores', () => {
  const cabecera: Fila = ['Fecha contable', 'Fecha valor', 'Descripción', 'Importe', 'Saldo', 'Divisa']

  it('saldo que no cuadra: no importa nada', () => {
    const filas: Fila[] = [
      cabecera,
      ['03/11/2026', '03/11/2026', 'B', -10, 80, 'EUR'],
      ['02/11/2026', '02/11/2026', 'A', -10, 100, 'EUR'],
    ]
    expect(() => parsearExtracto(filas)).toThrow(ErrorImportacion)
  })

  it('archivo sin columnas conocidas', () => {
    expect(() => parsearExtracto([['hola', 'adios']])).toThrow(/no parece un extracto/)
  })
})
