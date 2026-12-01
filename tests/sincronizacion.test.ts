import 'fake-indexeddb/auto'
import { readFileSync } from 'node:fs'
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { leerHoja } from '../src/importador/leerHoja'
import { parsearFilasKutxabank, type ExtractoLeido } from '../src/importador/kutxabank'
import { preverImportacion } from '../src/importador/fusionar'
import {
  cambiarCategoriaMovimiento,
  cambiarNota,
  borrarCategoria,
  importarExtracto,
} from '../src/categorias/operaciones'
import { crearPersona } from '../src/personas/operaciones'
import { asignarMovimiento, crearDeuda, eliminarPago } from '../src/deudas/operaciones'
import { saldoPersona } from '../src/deudas/saldos'
import { estadoInicial, type EstadoApp } from '../src/estado/tipos'
import { diferencias, fusionarEstados, sellar } from '../src/copias/fusion'
import {
  ContrasenaIncorrecta,
  CopiaNoValida,
  NecesitaContrasena,
  abrirCopia,
  adoptarClaveDeCopia,
  borrarTodo,
  cifrarCopia,
  crearBoveda,
  desbloquear,
  leerCopia,
  mismaClave,
} from '../src/seguridad/boveda'

let extracto: ExtractoLeido

beforeAll(async () => {
  const b = readFileSync(new URL('./fixtures/extracto-ejemplo.xls', import.meta.url))
  extracto = parsearFilasKutxabank(
    await leerHoja(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength), 'x.xls'),
  )
})

/** Simula un cambio del usuario en un dispositivo a una hora dada (como hace la app). */
const cambio = (e: EstadoApp, f: (e: EstadoApp) => EstadoApp, hora: string) => sellar(e, f(e), hora)
const T = (min: number) => `2026-12-01T10:${String(min).padStart(2, '0')}:00.000Z`

const sub = (desde: number, hasta: number): ExtractoLeido => {
  const movimientos = extracto.movimientos.slice(desde, hasta)
  return {
    movimientos,
    saldoInicial: movimientos[0]!.saldo - movimientos[0]!.importe,
    saldoFinal: movimientos.at(-1)!.saldo,
    periodoDesde: movimientos[0]!.fecha,
    periodoHasta: movimientos.at(-1)!.fecha,
  }
}
const importar = (e: EstadoApp, x: ExtractoLeido, id: string) =>
  importarExtracto(e, preverImportacion(x, e.movimientos), { importacionId: id, nombreArchivo: id, fecha: '' })
const mov = (e: EstadoApp, concepto: string) => e.movimientos.find((m) => m.concepto === concepto)!

describe('fusión de dos dispositivos', () => {
  it('extractos distintos en cada uno: se juntan sin duplicar y en orden', () => {
    const pc = cambio(estadoInicial(), (e) => importar(e, sub(0, 15), 'pc'), T(1))
    const movil = cambio(estadoInicial(), (e) => importar(e, sub(10, 24), 'movil'), T(2))
    const f = fusionarEstados(pc, movil)
    expect(f.movimientos).toHaveLength(24)
    for (let i = 1; i < f.movimientos.length; i++) {
      expect(f.movimientos[i - 1]!.saldo + f.movimientos[i]!.importe).toBe(f.movimientos[i]!.saldo)
    }
    expect(diferencias(pc, f).movimientos).toBe(9)
    // Y al revés da lo mismo.
    expect(fusionarEstados(movil, pc).movimientos.map((m) => m.id)).toEqual(f.movimientos.map((m) => m.id))
  })

  it('el mismo movimiento cambiado en los dos: gana el cambio más reciente', () => {
    const base = cambio(estadoInicial(), (e) => importar(e, extracto, 'i'), T(0))
    const id = mov(base, 'COMPRA T.C. PANADERIA EL TRIGO').id
    const pc = cambio(base, (e) => cambiarCategoriaMovimiento(e, id, 'ocio'), T(5))
    const movil = cambio(base, (e) => cambiarCategoriaMovimiento(e, id, 'comida-fuera'), T(7))
    expect(mov(fusionarEstados(pc, movil), 'COMPRA T.C. PANADERIA EL TRIGO').categoriaId).toBe('comida-fuera')
    expect(mov(fusionarEstados(movil, pc), 'COMPRA T.C. PANADERIA EL TRIGO').categoriaId).toBe('comida-fuera')
  })

  it('cambios distintos en cada uno se conservan los dos', () => {
    const base = cambio(estadoInicial(), (e) => importar(e, extracto, 'i'), T(0))
    const a = mov(base, 'COMPRA T.C. PANADERIA EL TRIGO').id
    const b = mov(base, 'MOVILIDAD EJEMPLO').id
    const pc = cambio(base, (e) => cambiarNota(e, a, 'pan de la semana'), T(5))
    const movil = cambio(base, (e) => cambiarCategoriaMovimiento(e, b, 'ocio'), T(6))
    const f = fusionarEstados(pc, movil)
    expect(mov(f, 'COMPRA T.C. PANADERIA EL TRIGO').nota).toBe('pan de la semana')
    expect(mov(f, 'MOVILIDAD EJEMPLO').categoriaId).toBe('ocio')
  })

  it('deuda creada en el PC y Bizum asignado en el móvil: el saldo cuadra en los dos', () => {
    let base = cambio(estadoInicial(), (e) => importar(e, extracto, 'i'), T(0))
    let lucia = ''
    base = cambio(base, (e) => {
      const r = crearPersona(e, 'Lucia')
      lucia = r.persona.id
      return crearDeuda(r.estado, { personaId: lucia, direccion: 'me_debe', importe: 3000, concepto: 'cena', fecha: '2026-03-01' })
    }, T(1))
    const movil = cambio(base, (e) => asignarMovimiento(e, mov(e, 'ENVIO BIZUM Lucia').id, lucia), T(3))
    const pc = cambio(base, (e) => cambiarNota(e, mov(e, 'MOVILIDAD EJEMPLO').id, 'x'), T(4))
    const f = fusionarEstados(pc, movil)
    expect(saldoPersona(f, lucia)).toBe(0)
    expect(mov(f, 'ENVIO BIZUM Lucia').personaId).toBe(lucia)
  })

  it('lo borrado en un dispositivo no reaparece al fusionar', () => {
    let base = cambio(estadoInicial(), (e) => importar(e, extracto, 'i'), T(0))
    let lucia = ''
    base = cambio(base, (e) => {
      const r = crearPersona(e, 'Lucia')
      lucia = r.persona.id
      const e2 = crearDeuda(r.estado, { personaId: lucia, direccion: 'me_debe', importe: 3000, concepto: '', fecha: '2026-03-01' })
      return asignarMovimiento(e2, mov(e2, 'ENVIO BIZUM Lucia').id, lucia)
    }, T(1))
    const pago = base.pagos[0]!.id
    const pc = cambio(base, (e) => eliminarPago(e, pago), T(5))
    const movil = base // el móvil no ha cambiado nada
    const f = fusionarEstados(movil, pc)
    expect(f.pagos).toHaveLength(0)
    expect(mov(f, 'ENVIO BIZUM Lucia').personaId).toBeUndefined()
    expect(saldoPersona(f, lucia)).toBe(3000)
  })

  it('el mismo Bizum asignado a personas distintas en cada uno: queda el más reciente', () => {
    let base = cambio(estadoInicial(), (e) => importar(e, extracto, 'i'), T(0))
    const ids: string[] = []
    base = cambio(base, (e) => {
      let x = e
      for (const n of ['Lucia', 'Pepe']) {
        const r = crearPersona(x, n)
        ids.push(r.persona.id)
        x = crearDeuda(r.estado, { personaId: r.persona.id, direccion: 'me_debe', importe: 3000, concepto: '', fecha: '2026-03-01' })
      }
      return x
    }, T(1))
    const id = mov(base, 'ENVIO BIZUM Lucia').id
    const pc = cambio(base, (e) => asignarMovimiento(e, id, ids[0]!), T(3))
    const movil = cambio(base, (e) => asignarMovimiento(e, id, ids[1]!), T(4))
    const f = fusionarEstados(pc, movil)
    expect(f.pagos.filter((p) => p.movimientoId === id)).toHaveLength(1)
    expect(mov(f, 'ENVIO BIZUM Lucia').personaId).toBe(ids[1])
    expect(saldoPersona(f, ids[0]!)).toBe(3000)
    expect(saldoPersona(f, ids[1]!)).toBe(0)
  })

  it('categoría borrada en un dispositivo: sus movimientos no quedan colgando en el otro', () => {
    const base = cambio(estadoInicial(), (e) => importar(e, extracto, 'i'), T(0))
    const pc = cambio(base, (e) => borrarCategoria(e, 'transporte', 'viajes'), T(5))
    const f = fusionarEstados(base, pc)
    expect(f.categorias.some((c) => c.id === 'transporte')).toBe(false)
    expect(f.movimientos.every((m) => f.categorias.some((c) => c.id === m.categoriaId))).toBe(true)
  })

  it('ajustes: gana el cambio más reciente', () => {
    const base = estadoInicial()
    const pc = cambio(base, (e) => ({ ...e, ajustes: { ...e.ajustes, minutosBloqueo: 10 } }), T(2))
    const movil = cambio(base, (e) => ({ ...e, ajustes: { ...e.ajustes, miNombre: ['Hector'] } }), T(3))
    expect(fusionarEstados(pc, movil).ajustes).toMatchObject({ miNombre: ['Hector'], minutosBloqueo: 5 })
  })

  it('fusionar con uno mismo no cambia nada', () => {
    const base = cambio(estadoInicial(), (e) => importar(e, extracto, 'i'), T(0))
    const f = fusionarEstados(base, base)
    expect(f.movimientos).toEqual(base.movimientos)
    expect(diferencias(base, f)).toEqual({ movimientos: 0, deudas: 0, pagos: 0, personas: 0 })
  })
})

describe('sellar', () => {
  it('marca lo que cambia y apunta lo borrado', () => {
    const base = cambio(estadoInicial(), (e) => importar(e, extracto, 'i'), T(0))
    expect(base.movimientos.every((m) => m.modificado === T(0))).toBe(true)
    const id = mov(base, 'MOVILIDAD EJEMPLO').id
    const e1 = cambio(base, (e) => cambiarNota(e, id, 'x'), T(9))
    expect(mov(e1, 'MOVILIDAD EJEMPLO').modificado).toBe(T(9))
    expect(mov(e1, 'COMPRA T.C. PANADERIA EL TRIGO').modificado).toBe(T(0))
    const e2 = cambio(e1, (e) => borrarCategoria(e, 'gasolina', 'otros-gastos'), T(10))
    expect(e2.borrados?.['categorias:gasolina']).toBe(T(10))
  })
})

describe('archivo de copia (.finanzas)', () => {
  beforeEach(async () => {
    await borrarTodo()
  })

  const ITER = 1_000

  it('con la misma clave se abre sin pedir contraseña', async () => {
    const sesion = await crearBoveda('frase de prueba 1', estadoInicial(), ITER)
    const estado = { ...estadoInicial(), ultimaCopia: 'x' }
    const texto = await cifrarCopia(sesion, estado, 'ordenador', T(0))
    expect(texto).not.toContain('ultimaCopia') // va cifrado
    const archivo = leerCopia(texto)
    expect(archivo).toMatchObject({ formato: 'finanzas-copia', dispositivo: 'ordenador', creado: T(0) })
    expect(mismaClave(archivo, sesion)).toBe(true)
    expect(await abrirCopia(archivo, sesion)).toEqual(estado)
  })

  it('de otro dispositivo (otra sal): pide la contraseña y después unifica la clave', async () => {
    const otro = await crearBoveda('frase de prueba 1', estadoInicial(), ITER) // el «móvil»
    const archivo = leerCopia(await cifrarCopia(otro, estadoInicial(), 'iphone', T(0)))
    await borrarTodo()
    const local = await crearBoveda('frase de prueba 1', estadoInicial(), ITER) // el «PC»: otra sal
    expect(mismaClave(archivo, local)).toBe(false)
    await expect(abrirCopia(archivo, local)).rejects.toBeInstanceOf(NecesitaContrasena)
    await expect(abrirCopia(archivo, local, 'otra frase mala')).rejects.toBeInstanceOf(ContrasenaIncorrecta)
    expect(await abrirCopia(archivo, local, 'frase de prueba 1')).toEqual(estadoInicial())

    const unificada = await adoptarClaveDeCopia(archivo, 'frase de prueba 1', estadoInicial())
    expect(mismaClave(archivo, unificada)).toBe(true)
    // Y la bóveda local se sigue abriendo con la misma contraseña.
    expect((await desbloquear('frase de prueba 1')).estado).toEqual(estadoInicial())
  })

  it('rechaza archivos que no son copias', () => {
    expect(() => leerCopia('hola')).toThrow(CopiaNoValida)
    expect(() => leerCopia('{"formato":"otra cosa"}')).toThrow(CopiaNoValida)
  })
})
