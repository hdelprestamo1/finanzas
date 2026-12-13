// Tests de CARACTERIZACIÓN de deudas y emparejado (v0.11.0): un guion completo con datos
// inventados y, en cada paso, una foto legible de saldos, desgloses y preguntas.
// Los identificadores se generan con un contador para que las instantáneas sean estables.

import { createHash } from 'node:crypto'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { estadoInicial, type EstadoApp, type Movimiento } from '../src/estado/tipos'
import { agregarAlias, crearPersona } from '../src/personas/operaciones'
import {
  asignarMovimiento,
  crearDeuda,
  crearDeudasGrupo,
  desasignarMovimiento,
  descartarMovimiento,
  eliminarDeuda,
  eliminarPago,
  marcarSaldada,
  repartirImporte,
  saldarConMovimiento,
} from '../src/deudas/operaciones'
import { desglosePersona, historialPersona, personasConSaldo, saldoPersona } from '../src/deudas/saldos'
import {
  asignarGrupo,
  bizumEnviadosSinAsignar,
  preguntasGrupo,
  preguntasPendientes,
  sugerencias,
  textoParaAlias,
} from '../src/deudas/emparejado'
import { importarExtracto } from '../src/categorias/operaciones'
import { preverImportacion } from '../src/importador/fusionar'
import { parsearExtracto } from '../src/importador'
import { filasKutxabank, generarMovimientos } from './utilidades/generador'

const huella = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 16)

let contador = 0
const espia = vi.spyOn(globalThis.crypto, 'randomUUID')
beforeEach(() => {
  contador = 0
  espia.mockImplementation(() => `id-${String(++contador).padStart(4, '0')}` as `${string}-${string}-${string}-${string}-${string}`)
})
afterAll(() => espia.mockRestore())

let saldoCadena = 100_000
function mov(id: string, fecha: string, importe: number, concepto: string, extra: Partial<Movimiento> = {}): Movimiento {
  saldoCadena += importe
  return {
    id, fecha, fechaValor: fecha, importe, saldo: saldoCadena, concepto,
    tipo: 'bizum', categoriaId: importe > 0 ? 'bizum-recibido' : 'bizum-enviado',
    categoriaManual: false, importacionId: 'x', ...extra,
  }
}

/** Foto legible del estado de deudas (con nombres en vez de ids). */
function foto(e: EstadoApp, hoy = '2026-11-30') {
  const nombre = (id: string) => e.personas.find((p) => p.id === id)?.nombre ?? id
  return {
    saldos: personasConSaldo(e).map(({ persona, saldo }) => [persona.nombre, saldo]),
    desgloses: Object.fromEntries(e.personas.map((p) => [p.nombre, desglosePersona(e, p.id)])),
    grupos: preguntasGrupo(e).map((g) => ({
      concepto: g.concepto,
      total: g.total,
      pendientes: g.pendientes.map((d) => nombre(d.personaId)),
      movimientos: g.movimientos.map((m) => m.id),
    })),
    preguntas: preguntasPendientes(e).map((p) => ({
      mov: p.movimiento.id,
      candidatos: p.candidatos.map((c) => [nombre(c.persona.id), c.fuerza, c.motivo, c.deuda?.concepto ?? null, c.saldarTodo ?? false]),
    })),
    enviadosSinAsignar: bizumEnviadosSinAsignar(e, hoy).map((m) => m.id),
  }
}

describe('caracterización: guion de deudas', () => {
  it('de principio a fin', () => {
    saldoCadena = 100_000
    let e = estadoInicial()
    e = { ...e, ajustes: { ...e.ajustes, miNombre: ['HECTOR'] } }
    const ids: Record<string, string> = {}
    for (const n of ['Ana Prueba', 'Pablo Prueba', 'Lucia Prueba', 'Luis Ficticio', 'Marta Inventada']) {
      const r = crearPersona(e, n)
      e = r.estado
      ids[n.split(' ')[0]!] = r.persona.id
    }
    e = agregarAlias(e, ids.Luis!, 'el tiburon')
    const pasos: Record<string, unknown> = {}

    // Deudas sueltas, cruzadas y un grupo.
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 3000, concepto: 'Concierto', fecha: '2026-10-01' })
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 1000, concepto: 'Taxi', fecha: '2026-10-02' })
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'le_debo', importe: 2200, concepto: 'Compra', fecha: '2026-10-03' })
    e = crearDeuda(e, { personaId: ids.Luis!, direccion: 'le_debo', importe: 1420, concepto: 'Gasolina', fecha: '2026-10-05' })
    e = crearDeuda(e, { personaId: ids.Marta!, direccion: 'me_debe', importe: 495, concepto: 'Cafe', fecha: '2026-10-06' })
    const reparto = repartirImporte(6000, 3, true)
    pasos.reparto = reparto
    e = crearDeudasGrupo(e, {
      personaIds: [ids.Ana!, ids.Pablo!, ids.Lucia!], importes: reparto, direccion: 'me_debe', concepto: 'Cena viernes', fecha: '2026-11-06',
    })
    pasos.trasDeudas = foto(e)

    // Llegan movimientos del banco.
    e = {
      ...e,
      movimientos: [
        mov('m01', '2026-10-04', 1800, 'ENVIO BIZUM te debo esto', { textoLibre: 'te debo esto' }),
        mov('m02', '2026-10-07', -1500, 'ENVIO BIZUM gasolina', { textoLibre: 'gasolina' }),
        mov('m03', '2026-10-08', 500, 'ENVIO BIZUM toma', { textoLibre: 'toma' }),
        mov('m04', '2026-11-07', 1500, 'ENVIO BIZUM cena', { textoLibre: 'cena' }),
        mov('m05', '2026-11-07', 1500, 'ENVIO BIZUM pizza', { textoLibre: 'pizza' }),
        mov('m06', '2026-11-08', 800, 'ENVIO BIZUM cervezas', { textoLibre: 'cervezas' }),
        mov('m07', '2026-11-09', 1500, 'ENVIO BIZUM HECTOR gracias', { textoLibre: 'HECTOR gracias' }),
        mov('m08', '2026-11-20', -700, 'ENVIO BIZUM el tiburon', { textoLibre: 'el tiburon' }),
        mov('m09', '2026-11-25', -1234, 'ENVIO BIZUM Envio de dinero con Bizum', { textoLibre: null }),
        mov('m10', '2026-11-26', 4000, 'TRANSF. 0049', { tipo: 'transferencia', textoLibre: null }),
      ],
    }
    pasos.trasMovimientos = foto(e)
    pasos.sugerenciasUnaAUna = e.movimientos.map((m) => [m.id, sugerencias(m, e).map((c) => c.persona.nombre)])
    pasos.alias = e.movimientos.map((m) => textoParaAlias(m))

    // Saldar todo con Ana (18 € de balance), Luis por concepto con redondeo, Marta casi igual.
    e = saldarConMovimiento(e, 'm01', ids.Ana!)
    const gasolina = sugerencias(e.movimientos.find((m) => m.id === 'm02')!, e)[0]!
    e = asignarMovimiento(e, 'm02', ids.Luis!, undefined, gasolina.deuda?.id)
    const cafe = sugerencias(e.movimientos.find((m) => m.id === 'm03')!, e)[0]!
    e = asignarMovimiento(e, 'm03', ids.Marta!, undefined, cafe.deuda?.id)
    pasos.trasSaldar = foto(e)

    // Grupo: falta Lucía.
    const grupo = preguntasGrupo(e)[0]!
    e = asignarGrupo(e, grupo, grupo.pendientes.length > grupo.movimientos.length ? [ids.Lucia!] : [])
    pasos.trasGrupo = foto(e)

    // Descartar, desasignar, eliminar pago y deuda, marcar saldada.
    e = descartarMovimiento(e, 'm06')
    e = desasignarMovimiento(e, 'm03')
    pasos.trasDesasignar = foto(e)
    const pagoLuis = e.pagos.find((p) => p.movimientoId === 'm02')!
    e = eliminarPago(e, pagoLuis.id)
    const deudaLucia = e.deudas.find((d) => d.personaId === ids.Lucia)!
    e = eliminarDeuda(e, deudaLucia.id)
    e = marcarSaldada(e, ids.Marta!, '2026-11-30')
    pasos.final = foto(e)
    pasos.historialAna = historialPersona(e, ids.Ana!).map((h) =>
      h.tipo === 'deuda' ? ['deuda', h.deuda.concepto, h.deuda.importe] : ['pago', h.pago.importe, h.pago.redondeoDe ?? null, h.pago.manual],
    )
    pasos.saldosFinales = Object.fromEntries(Object.entries(ids).map(([n, id]) => [n, saldoPersona(e, id)]))
    pasos.pagos = e.pagos.map((p) => [p.id, p.personaId, p.importe, p.movimientoId ?? null, p.deudaId ?? null, p.redondeoDe ?? null])

    expect(pasos).toMatchSnapshot()
  })
})

describe('caracterización: emparejado sobre un extracto grande', () => {
  it('sugerencias para 1.000 movimientos inventados', () => {
    const brutos = generarMovimientos(77)
    let e = estadoInicial()
    const prevision = preverImportacion(parsearExtracto(filasKutxabank(brutos)), [])
    e = importarExtracto(e, prevision, { importacionId: 'imp', nombreArchivo: 'x.xls', fecha: '2026-12-01T00:00:00.000Z' })
    const ids: string[] = []
    for (const n of ['Ana Prueba', 'Pablo Prueba', 'Lucia Prueba']) {
      const r = crearPersona(e, n)
      e = r.estado
      ids.push(r.persona.id)
    }
    e = crearDeuda(e, { personaId: ids[0]!, direccion: 'me_debe', importe: 2500, concepto: 'Cena', fecha: '2026-09-01' })
    e = crearDeuda(e, { personaId: ids[1]!, direccion: 'le_debo', importe: 1800, concepto: 'Entradas cine', fecha: '2026-09-10' })
    e = crearDeudasGrupo(e, { personaIds: ids, importes: [1200, 1200, 1200], direccion: 'me_debe', concepto: 'Pizza', fecha: '2026-10-01' })
    const preguntas = preguntasPendientes(e).map((p) => [p.movimiento.id, p.candidatos.map((c) => [c.persona.nombre, c.motivo, c.saldarTodo ?? false])])
    const grupos = preguntasGrupo(e).map((g) => [g.concepto, g.movimientos.map((m) => m.id)])
    expect({
      preguntas: preguntas.length,
      grupos,
      enviados: bizumEnviadosSinAsignar(e, '2026-11-30').length,
      huella: huella(preguntas),
    }).toMatchSnapshot()
  })
})
