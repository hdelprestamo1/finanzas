// Tests de CARACTERIZACIÓN: fijan el comportamiento actual (v0.11.0) de la importación, el
// orden y los resúmenes con un extracto inventado grande y determinista. Si al limpiar el
// código cambia alguna instantánea, ha cambiado el comportamiento: hay que revisarlo a
// propósito, nunca actualizar las instantáneas sin mirar.

import { createHash } from 'node:crypto'
import { describe, expect, it } from 'vitest'
import { parsearExtracto } from '../src/importador'
import { preverImportacion } from '../src/importador/fusionar'
import { importarExtracto } from '../src/categorias/operaciones'
import { estadoInicial, type EstadoApp, type Movimiento } from '../src/estado/tipos'
import {
  anios,
  mesesConDatos,
  mesPorDefecto,
  resumenPeriodo,
  serieMensual,
  serieSaldo,
  serieSaldoDiaria,
} from '../src/estadisticas/resumen'
import { filasFechaContable, filasKutxabank, generarMovimientos } from './utilidades/generador'

const huella = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16)
const SEMILLA = 20261213
const brutos = generarMovimientos(SEMILLA)

function importar(e: EstadoApp, filas: ReturnType<typeof filasKutxabank>, n: number): EstadoApp {
  const prevision = preverImportacion(parsearExtracto(filas), e.movimientos)
  return importarExtracto(e, prevision, { importacionId: `imp${n}`, nombreArchivo: `prueba${n}.xls`, fecha: '2026-12-01T10:00:00.000Z' })
}

/** Movimientos sin el id de importación (para comparar importaciones distintas). */
const sinImportacion = (ms: readonly Movimiento[]) => ms.map(({ importacionId: _i, ...m }) => m)

describe('caracterización: lectura de extractos', () => {
  it('el generador es determinista', () => {
    expect(brutos.length).toMatchInlineSnapshot(`1009`)
    expect(huella(brutos)).toMatchInlineSnapshot(`"9238b0a3708fed8d"`)
  })

  it('formato Kutxabank', () => {
    const ex = parsearExtracto(filasKutxabank(brutos))
    const tipos: Record<string, number> = {}
    for (const m of ex.movimientos) tipos[m.tipo] = (tipos[m.tipo] ?? 0) + 1
    expect({
      n: ex.movimientos.length,
      saldoInicial: ex.saldoInicial,
      saldoFinal: ex.saldoFinal,
      desde: ex.periodoDesde,
      hasta: ex.periodoHasta,
      tipos,
      noReconocidos: ex.movimientos.filter((m) => !m.reconocido).length,
      huella: huella(ex),
    }).toMatchSnapshot()
  })

  it('formato «Fecha contable» (orden inverso)', () => {
    const ex = parsearExtracto(filasFechaContable(brutos))
    const tipos: Record<string, number> = {}
    for (const m of ex.movimientos) tipos[m.tipo] = (tipos[m.tipo] ?? 0) + 1
    expect({
      n: ex.movimientos.length,
      saldoInicial: ex.saldoInicial,
      saldoFinal: ex.saldoFinal,
      desde: ex.periodoDesde,
      hasta: ex.periodoHasta,
      tipos,
      nombres: [...new Set(ex.movimientos.map((m) => m.nombreEnConcepto).filter(Boolean))].sort(),
      huella: huella(ex),
    }).toMatchSnapshot()
    // Mismos importes y saldos, en el mismo orden, que el otro formato.
    const k = parsearExtracto(filasKutxabank(brutos))
    expect(ex.movimientos.map((m) => [m.fecha, m.importe, m.saldo])).toEqual(
      k.movimientos.map((m) => [m.fecha, m.importe, m.saldo]),
    )
  })
})

describe('caracterización: importar y fusionar extractos', () => {
  const todo = importar(estadoInicial(), filasKutxabank(brutos), 1)

  it('importar todo de una vez', () => {
    const cats: Record<string, number> = {}
    for (const m of todo.movimientos) cats[m.categoriaId] = (cats[m.categoriaId] ?? 0) + 1
    expect({
      n: todo.movimientos.length,
      categorias: cats,
      importacion: todo.importaciones[0],
      huella: huella(todo.movimientos),
    }).toMatchSnapshot()
  })

  it('en tres trozos solapados da exactamente lo mismo', () => {
    const tercio = Math.floor(brutos.length / 3)
    let e = estadoInicial()
    e = importar(e, filasKutxabank(brutos.slice(0, tercio + 40)), 1)
    e = importar(e, filasKutxabank(brutos.slice(tercio - 25, 2 * tercio + 30)), 2)
    e = importar(e, filasKutxabank(brutos.slice(2 * tercio - 60)), 3)
    expect(sinImportacion(e.movimientos)).toEqual(sinImportacion(todo.movimientos))
    expect(e.importaciones.map((i) => [i.filasLeidas, i.filasNuevas, i.filasDuplicadas])).toMatchSnapshot()
  })

  it('reimportar el mismo extracto no añade nada', () => {
    const prevision = preverImportacion(parsearExtracto(filasKutxabank(brutos)), todo.movimientos)
    expect([prevision.nuevos, prevision.duplicados, prevision.avisoContinuidad]).toEqual([0, brutos.length, null])
  })

  it('un hueco en los datos se avisa', () => {
    const e = importar(estadoInicial(), filasKutxabank(brutos.slice(0, 300)), 1)
    const prevision = preverImportacion(parsearExtracto(filasKutxabank(brutos.slice(320, 600))), e.movimientos)
    expect(prevision.avisoContinuidad).toMatchSnapshot()
  })

  it('resúmenes mensuales, anuales y series', () => {
    const meses = [...new Set(todo.movimientos.map((m) => m.fecha.slice(0, 7)))]
    const tabla = Object.fromEntries(
      meses.map((mes) => {
        const r = resumenPeriodo(todo.movimientos, todo.categorias, mes)
        return [mes, [r.ingresos, r.gastos, r.balance, r.movimientos]]
      }),
    )
    expect(tabla).toMatchSnapshot()
    const anual = anios(todo.movimientos).map((a) => resumenPeriodo(todo.movimientos, todo.categorias, a))
    expect(anual).toMatchSnapshot()
    expect(serieMensual(todo.movimientos, todo.categorias, mesesConDatos(todo.movimientos, '2026-11', 12))).toMatchSnapshot()
    const diaria = serieSaldoDiaria(todo.movimientos)
    expect({ dias: diaria.length, primero: diaria[0], ultimo: diaria.at(-1), huella: huella(diaria) }).toMatchSnapshot()
    expect(huella(serieSaldo(todo.movimientos))).toMatchSnapshot()
    expect([mesPorDefecto(todo.movimientos, '2026-12-13'), mesPorDefecto(todo.movimientos, '2026-11-02')]).toEqual([
      '2026-11',
      '2026-11',
    ])
  })
})
