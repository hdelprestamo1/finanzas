// Invariantes: reglas que deben cumplirse SIEMPRE, comprobadas con cientos de casos
// aleatorios (pero reproducibles: semilla fija). Y tablas de formato de importes y fechas.

import { describe, expect, it } from 'vitest'
import { parsearExtracto } from '../src/importador'
import { preverImportacion } from '../src/importador/fusionar'
import { importarExtracto } from '../src/categorias/operaciones'
import { ordenarPorCadena, roturas } from '../src/importador/orden'
import { estadoInicial, type EstadoApp } from '../src/estado/tipos'
import { resumenPeriodo } from '../src/estadisticas/resumen'
import { crearPersona } from '../src/personas/operaciones'
import {
  asignarMovimiento,
  crearDeuda,
  importeParecido,
  marcarSaldada,
  repartirImporte,
  saldarConMovimiento,
} from '../src/deudas/operaciones'
import { saldoPersona, saldos } from '../src/deudas/saldos'
import { fusionarEstados, sellar } from '../src/copias/fusion'
import { euros, eurosConSigno, fechaCorta, fechaLarga, nombreMes } from '../src/utilidades/formato'
import { leerImporteUsuario } from '../src/utilidades/importe'
import { leerCentimos, leerFecha } from '../src/importador/kutxabank'
import { diasEntre, enRango } from '../src/utilidades/rango'
import { aleatorio, filasKutxabank, generarMovimientos } from './utilidades/generador'

const r = aleatorio(424242)
const entre = (a: number, b: number) => a + Math.floor(r() * (b - a + 1))

function importado(semilla: number): EstadoApp {
  const brutos = generarMovimientos(semilla, '2026-01-01', '2026-06-30')
  const prevision = preverImportacion(parsearExtracto(filasKutxabank(brutos)), [])
  return importarExtracto(estadoInicial(), prevision, { importacionId: 'i', nombreArchivo: 'x.xls', fecha: '2026-07-01T00:00:00.000Z' })
}

describe('invariantes de importes y saldos', () => {
  const casos = [1, 2, 3, 4, 5].map(importado)

  it('ingresos − gastos = suma de importes (cada mes)', () => {
    for (const e of casos) {
      for (const mes of ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06']) {
        const r = resumenPeriodo(e.movimientos, e.categorias, mes)
        const suma = e.movimientos.filter((m) => m.fecha.startsWith(mes)).reduce((s, m) => s + m.importe, 0)
        expect(r.ingresos - r.gastos).toBe(suma)
        expect(r.balance).toBe(suma)
        expect(Number.isInteger(r.ingresos) && Number.isInteger(r.gastos)).toBe(true)
      }
    }
  })

  it('saldo final = saldo inicial + suma de importes, y la cadena no se rompe', () => {
    for (const e of casos) {
      const imp = e.importaciones[0]!
      expect(imp.saldoInicial + e.movimientos.reduce((s, m) => s + m.importe, 0)).toBe(imp.saldoFinal)
      expect(roturas(e.movimientos)).toEqual([])
    }
  })

  it('reordenar no pierde ni duplica, y es idempotente aunque lleguen desordenados', () => {
    for (const e of casos) {
      const barajado = [...e.movimientos].sort(() => r() - 0.5)
      const ordenado = ordenarPorCadena(barajado)
      expect(ordenado).toHaveLength(e.movimientos.length)
      expect(new Set(ordenado.map((m) => m.id)).size).toBe(e.movimientos.length)
      expect(ordenarPorCadena(ordenado)).toEqual(ordenado)
      expect(roturas(ordenado)).toEqual([])
    }
  })
})

describe('invariantes de deudas', () => {
  it('repartir: suma el total y nadie paga más de 1 céntimo de diferencia', () => {
    for (let i = 0; i < 500; i++) {
      const total = entre(1, 1_000_000)
      const personas = entre(1, 12)
      const incluirme = r() < 0.5
      const partes = repartirImporte(total, personas, incluirme)
      expect(partes).toHaveLength(personas)
      expect(Math.max(...partes) - Math.min(...partes)).toBeLessThanOrEqual(1)
      const mia = incluirme ? Math.floor(total / (personas + 1)) : 0
      if (!incluirme) expect(partes.reduce((s, x) => s + x, 0)).toBe(total)
      else expect(total - partes.reduce((s, x) => s + x, 0)).toBeGreaterThanOrEqual(mia)
    }
  })

  it('«casi igual» es simétrico en la diferencia y nunca acepta 1 € o más', () => {
    for (let i = 0; i < 500; i++) {
      const debido = entre(1, 50_000)
      const pagado = debido + entre(-150, 150)
      if (pagado <= 0) continue
      const ok = importeParecido(pagado, debido)
      if (Math.abs(pagado - debido) >= 100) expect(ok).toBe(false)
      if (pagado === debido) expect(ok).toBe(true)
    }
  })

  it('marcar saldada y saldar todo dejan a la persona exactamente en 0', () => {
    for (let i = 0; i < 200; i++) {
      let e = estadoInicial()
      const { estado, persona } = crearPersona(e, 'Persona Inventada')
      e = estado
      const n = entre(1, 5)
      for (let j = 0; j < n; j++) {
        e = crearDeuda(e, {
          personaId: persona.id, direccion: r() < 0.6 ? 'me_debe' : 'le_debo', importe: entre(100, 20_000), concepto: 'X', fecha: '2026-01-01',
        })
      }
      const saldo = saldoPersona(e, persona.id)
      if (saldo === 0) continue
      expect(saldoPersona(marcarSaldada(e, persona.id, '2026-02-01'), persona.id)).toBe(0)
      // Un Bizum por el balance con unos céntimos de diferencia.
      const importe = saldo + Math.sign(saldo) * entre(0, 20)
      const m = {
        id: 'b', fecha: '2026-02-01', fechaValor: '2026-02-01', importe, saldo: 0, concepto: 'ENVIO BIZUM x',
        tipo: 'bizum' as const, textoLibre: 'x', categoriaId: 'bizum-recibido', categoriaManual: false, importacionId: 'x',
      }
      const conMov = { ...e, movimientos: [m] }
      if (importeParecido(Math.abs(importe), Math.abs(saldo))) {
        expect(saldoPersona(saldarConMovimiento(conMov, 'b', persona.id), persona.id)).toBe(0)
      }
    }
  })

  it('saldos() coincide con saldoPersona() para todos', () => {
    let e = estadoInicial()
    const ids: string[] = []
    for (let i = 0; i < 6; i++) {
      const res = crearPersona(e, `Persona ${i}`)
      e = res.estado
      ids.push(res.persona.id)
    }
    for (let i = 0; i < 100; i++) {
      e = crearDeuda(e, { personaId: ids[entre(0, 5)]!, direccion: r() < 0.5 ? 'me_debe' : 'le_debo', importe: entre(1, 9999), concepto: 'x', fecha: '2026-01-01' })
    }
    const mapa = saldos(e)
    for (const id of ids) expect(mapa.get(id) ?? 0).toBe(saldoPersona(e, id))
  })
})

describe('invariantes de sincronización', () => {
  function conAsignaciones(): EstadoApp {
    let e = importado(9)
    const { estado, persona } = crearPersona(e, 'Ana Prueba')
    e = estado
    e = crearDeuda(e, { personaId: persona.id, direccion: 'me_debe', importe: 5000, concepto: 'Cena', fecha: '2026-01-01' })
    const bizums = e.movimientos.filter((m) => m.tipo === 'bizum' && m.importe > 0).slice(0, 3)
    for (const b of bizums) e = asignarMovimiento(e, b.id, persona.id)
    return sellar(estadoInicial(), e, '2026-07-01T00:00:00.000Z')
  }

  it('fusionar un estado consigo mismo no cambia nada', () => {
    const e = conAsignaciones()
    const f = fusionarEstados(e, e)
    expect(f.movimientos).toEqual(e.movimientos)
    expect(f.pagos).toEqual(e.pagos)
    expect(f.deudas).toEqual(e.deudas)
    expect(f.personas).toEqual(e.personas)
  })

  it('el orden de los dos dispositivos no cambia el contenido', () => {
    const e = conAsignaciones()
    const a = sellar(e, { ...e, deudas: e.deudas.map((d) => ({ ...d, concepto: 'Cena (móvil)' })) }, '2026-07-02T00:00:00.000Z')
    const b = sellar(e, { ...e, personas: e.personas.map((p) => ({ ...p, nombre: 'Ana P.' })) }, '2026-07-03T00:00:00.000Z')
    const ab = fusionarEstados(a, b)
    const ba = fusionarEstados(b, a)
    const ordenar = <T extends { id: string }>(x: T[]) => [...x].sort((p, q) => p.id.localeCompare(q.id))
    expect(ordenar(ab.deudas)).toEqual(ordenar(ba.deudas))
    expect(ordenar(ab.personas)).toEqual(ordenar(ba.personas))
    expect(ordenar(ab.pagos)).toEqual(ordenar(ba.pagos))
    expect(ab.movimientos).toEqual(ba.movimientos)
  })
})

describe('tablas de formato (comportamiento actual)', () => {
  it('euros', () => {
    expect([0, 1, -1, 99, 100, 123456, -176035, 100000000].map(euros)).toMatchInlineSnapshot(`
      [
        "0,00 €",
        "0,01 €",
        "-0,01 €",
        "0,99 €",
        "1,00 €",
        "1.234,56 €",
        "-1.760,35 €",
        "1.000.000,00 €",
      ]
    `)
    expect([0, 5, -5, 150].map(eurosConSigno)).toMatchInlineSnapshot(`
      [
        "0,00 €",
        "+0,05 €",
        "-0,05 €",
        "+1,50 €",
      ]
    `)
  })

  it('fechas', () => {
    expect([fechaCorta('2026-03-02'), nombreMes('2026-12'), fechaLarga('2026-03-02'), fechaLarga('2028-02-29')]).toMatchInlineSnapshot(`
      [
        "02/03/2026",
        "diciembre 2026",
        "lunes, 2 de marzo de 2026",
        "martes, 29 de febrero de 2028",
      ]
    `)
    expect([leerFecha('02/03/2026'), leerFecha('2/3/26'), leerFecha('31/02/2026'), leerFecha('29/02/2028'), leerFecha(46000), leerFecha('2026-03-02')]).toMatchInlineSnapshot(`
      [
        "2026-03-02",
        "2026-03-02",
        null,
        "2028-02-29",
        "2025-12-09",
        null,
      ]
    `)
    expect([diasEntre('2026-03-28', '2026-03-30'), diasEntre('2026-10-24', '2026-10-26'), enRango('2026-01-01', '', '')]).toEqual([3, 3, true])
  })

  it('importes escritos por el usuario y del Excel', () => {
    const textos = ['12,50', '12.5', '1.234,56 €', '1.500', '0,01', '0', '-5', 'abc', '', '1,234.56', '12,345', ' 7 ']
    expect(textos.map((t) => [t, leerImporteUsuario(t)])).toMatchInlineSnapshot(`
      [
        [
          "12,50",
          1250,
        ],
        [
          "12.5",
          1250,
        ],
        [
          "1.234,56 €",
          123456,
        ],
        [
          "1.500",
          150000,
        ],
        [
          "0,01",
          1,
        ],
        [
          "0",
          null,
        ],
        [
          "-5",
          null,
        ],
        [
          "abc",
          null,
        ],
        [
          "",
          null,
        ],
        [
          "1,234.56",
          123,
        ],
        [
          "12,345",
          1235,
        ],
        [
          " 7 ",
          700,
        ],
      ]
    `)
    expect([12.5, -0.29, 1234.56, 0.1 + 0.2, '−5,00', '+3,10', '1 234,56'].map((v) => leerCentimos(v))).toMatchInlineSnapshot(`
      [
        1250,
        -29,
        123456,
        30,
        null,
        310,
        123456,
      ]
    `)
  })
})
