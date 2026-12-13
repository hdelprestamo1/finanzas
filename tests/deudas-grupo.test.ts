import { describe, expect, it } from 'vitest'
import { estadoInicial, type EstadoApp, type Movimiento } from '../src/estado/tipos'
import { crearPersona } from '../src/personas/operaciones'
import { crearDeuda, crearDeudasGrupo, repartirImporte } from '../src/deudas/operaciones'
import { saldoPersona } from '../src/deudas/saldos'
import { asignarGrupo, preguntasGrupo, preguntasPendientes, sugerencias } from '../src/deudas/emparejado'

// Datos inventados.
function bizum(id: string, textoLibre: string | null, importe: number, fecha: string): Movimiento {
  return {
    id, fecha, fechaValor: fecha, importe, saldo: 0, concepto: 'ENVIO BIZUM ' + (textoLibre ?? ''),
    tipo: 'bizum', textoLibre, categoriaId: importe > 0 ? 'bizum-recibido' : 'bizum-enviado',
    categoriaManual: false, importacionId: 'x',
  }
}

function personas(nombres: string[]): { e: EstadoApp; ids: Record<string, string> } {
  let e = estadoInicial()
  const ids: Record<string, string> = {}
  for (const n of nombres) {
    const r = crearPersona(e, n)
    e = r.estado
    ids[n] = r.persona.id
  }
  return { e, ids }
}

const con = (e: EstadoApp, ...m: Movimiento[]): EstadoApp => ({ ...e, movimientos: [...e.movimientos, ...m] })

describe('repartir un gasto', () => {
  it('reparte el total y los céntimos sobrantes', () => {
    expect(repartirImporte(6000, 3, true)).toEqual([1500, 1500, 1500]) // 60 € entre 4 (yo incluido)
    expect(repartirImporte(1000, 3, false)).toEqual([334, 333, 333])
    expect(repartirImporte(0, 3, false)).toEqual([])
  })

  it('crea una deuda por persona con el mismo grupo', () => {
    const { e, ids } = personas(['Ana', 'Pablo'])
    const g = crearDeudasGrupo(e, {
      personaIds: [ids.Ana!, ids.Pablo!], importes: [1500, 1500], direccion: 'me_debe', concepto: ' Cena viernes ', fecha: '2026-11-06',
    })
    expect(g.deudas).toHaveLength(2)
    expect(new Set(g.deudas.map((d) => d.grupoId)).size).toBe(1)
    expect(g.deudas[0]!.concepto).toBe('Cena viernes')
    expect(saldoPersona(g, ids.Pablo!)).toBe(1500)
  })
})

describe('coincidencia por concepto de la deuda', () => {
  it('«cervezas» ↔ deuda «Cerveza jueves» → fuerte por concepto, con la deuda', () => {
    let { e, ids } = personas(['Ana', 'Luis'])
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 800, concepto: 'Cerveza jueves', fecha: '2026-11-05' })
    e = crearDeuda(e, { personaId: ids.Luis!, direccion: 'me_debe', importe: 2000, concepto: 'Gasolina', fecha: '2026-11-05' })
    e = con(e, bizum('b1', 'cervezas 🍺', 800, '2026-11-07'))
    const s = sugerencias(e.movimientos[0]!, e)
    expect(s).toHaveLength(1)
    expect(s[0]).toMatchObject({ fuerza: 'fuerte', motivo: 'concepto' })
    expect(s[0]!.persona.nombre).toBe('Ana')
    expect(s[0]!.deuda?.concepto).toBe('Cerveza jueves')
  })

  it('importe de una deuda concreta (no del total) → débil con esa deuda', () => {
    let { e, ids } = personas(['Ana'])
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 1500, concepto: 'Cena', fecha: '2026-11-01' })
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 2500, concepto: 'Taxi', fecha: '2026-11-02' })
    e = con(e, bizum('b1', 'gracias', 2500, '2026-11-08'))
    const s = sugerencias(e.movimientos[0]!, e)
    expect(s).toEqual([expect.objectContaining({ fuerza: 'debil', motivo: 'importe' })])
    expect(s[0]!.deuda?.concepto).toBe('Taxi')
  })

  it('fuera de plazo (más de 60 días) no coincide por concepto', () => {
    let { e, ids } = personas(['Ana'])
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 800, concepto: 'Cervezas', fecha: '2026-01-01' })
    e = con(e, bizum('b1', 'cervezas', 700, '2026-06-01'))
    expect(sugerencias(e.movimientos[0]!, e)).toEqual([])
  })
})

describe('pagos de grupo: ¿quién falta?', () => {
  function cena() {
    const { e, ids } = personas(['Ana', 'Pablo', 'Lucía', 'Marta'])
    const g = crearDeudasGrupo(e, {
      personaIds: [ids.Ana!, ids.Pablo!, ids['Lucía']!, ids.Marta!], importes: [1500, 1500, 1500, 1500],
      direccion: 'me_debe', concepto: 'Cena viernes', fecha: '2026-11-06',
    })
    return { e: g, ids }
  }

  it('3 Bizum de 15 € → una sola pregunta de grupo, no tres individuales', () => {
    let { e } = cena()
    e = con(e, bizum('b1', 'cena', 1500, '2026-11-07'), bizum('b2', '🍕', 1500, '2026-11-07'), bizum('b3', 'gracias', 1500, '2026-11-09'))
    const [p, ...resto] = preguntasGrupo(e)
    expect(resto).toEqual([])
    expect(p!.movimientos.map((m) => m.id)).toEqual(['b1', 'b2', 'b3'])
    expect(p!.pendientes).toHaveLength(4)
    expect(preguntasPendientes(e)).toEqual([])
  })

  it('sin concepto parecido y pasadas dos semanas, no se considera del grupo', () => {
    let { e } = cena()
    e = con(e, bizum('b1', 'regalo', 1500, '2026-12-01'))
    expect(preguntasGrupo(e)).toEqual([])
    e = con(e, bizum('b2', 'la cena', 1500, '2026-12-01'))
    expect(preguntasGrupo(e)[0]!.movimientos.map((m) => m.id)).toEqual(['b2'])
  })

  it('responder «falta Marta» asigna los 3 Bizum a los demás y deja a Marta pendiente', () => {
    let { e, ids } = cena()
    e = con(e, bizum('b1', 'cena', 1500, '2026-11-07'), bizum('b2', 'cena', 1500, '2026-11-07'), bizum('b3', 'cena', 1500, '2026-11-08'))
    const p = preguntasGrupo(e)[0]!
    expect(() => asignarGrupo(e, p, [])).toThrow()
    e = asignarGrupo(e, p, [ids.Marta!])
    expect(saldoPersona(e, ids.Ana!)).toBe(0)
    expect(saldoPersona(e, ids.Pablo!)).toBe(0)
    expect(saldoPersona(e, ids['Lucía']!)).toBe(0)
    expect(saldoPersona(e, ids.Marta!)).toBe(1500)
    expect(e.pagos.every((x) => x.deudaId)).toBe(true)
    expect(preguntasGrupo(e)).toEqual([])
    // Cuando Marta paga, la pregunta es solo por ella.
    e = con(e, bizum('b4', 'cena', 1500, '2026-11-10'))
    const q = preguntasGrupo(e)[0]!
    expect(q.pendientes.map((d) => d.personaId)).toEqual([ids.Marta!])
    e = asignarGrupo(e, q, [])
    expect(saldoPersona(e, ids.Marta!)).toBe(0)
  })

  it('si el Bizum lleva el nombre de alguien del grupo, se le asigna a esa persona', () => {
    let { e, ids } = cena()
    e = con(e, bizum('b1', 'Pablo cena', 1500, '2026-11-07'))
    e = asignarGrupo(e, preguntasGrupo(e)[0]!, [ids.Ana!, ids['Lucía']!, ids.Marta!])
    expect(saldoPersona(e, ids.Pablo!)).toBe(0)
  })

  it('un Bizum con el nombre de alguien de fuera del grupo no se cuenta', () => {
    let { e, ids } = cena()
    const r = crearPersona(e, 'Jorge')
    e = crearDeuda(r.estado, { personaId: r.persona.id, direccion: 'me_debe', importe: 1500, concepto: 'Libro', fecha: '2026-11-01' })
    e = con(e, bizum('b1', 'Jorge', 1500, '2026-11-07'))
    expect(preguntasGrupo(e)).toEqual([])
    expect(preguntasPendientes(e)[0]!.candidatos[0]!.persona.nombre).toBe('Jorge')
    expect(ids.Ana).toBeTruthy()
  })
})

describe('importes casi iguales (redondeos)', () => {
  it('qué cuenta como «casi igual»', async () => {
    const { importeParecido } = await import('../src/deudas/operaciones')
    expect(importeParecido(500, 495)).toBe(true) // 4,95 → 5
    expect(importeParecido(1500, 1420)).toBe(true) // 14,20 → 15
    expect(importeParecido(490, 495)).toBe(true) // se queda corto unos céntimos
    expect(importeParecido(100, 40)).toBe(false) // 0,40 → 1: demasiado en proporción
    expect(importeParecido(2000, 1850)).toBe(false) // 1,50 € de diferencia
  })

  it('Bizum de 5,00 por una deuda de 4,95 → se sugiere y queda al día con un redondeo', async () => {
    const { asignarMovimiento, desasignarMovimiento } = await import('../src/deudas/operaciones')
    let { e, ids } = personas(['Ana'])
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 495, concepto: 'Café', fecha: '2026-11-01' })
    e = con(e, bizum('b1', 'gracias', 500, '2026-11-02'))
    const [c] = sugerencias(e.movimientos[0]!, e)
    expect(c).toMatchObject({ fuerza: 'debil', motivo: 'importe' })
    expect(c!.deuda?.importe).toBe(495)
    e = asignarMovimiento(e, 'b1', ids.Ana!, undefined, c!.deuda!.id)
    expect(saldoPersona(e, ids.Ana!)).toBe(0)
    expect(e.pagos.find((p) => p.redondeoDe === 'b1')?.importe).toBe(-5)
    // Al quitar la asignación se va también el redondeo.
    e = desasignarMovimiento(e, 'b1')
    expect(e.pagos).toEqual([])
    expect(saldoPersona(e, ids.Ana!)).toBe(495)
  })

  it('también cuando yo debo y envío de más', async () => {
    const { asignarMovimiento } = await import('../src/deudas/operaciones')
    let { e, ids } = personas(['Luis'])
    e = crearDeuda(e, { personaId: ids.Luis!, direccion: 'le_debo', importe: 1420, concepto: 'Gasolina', fecha: '2026-11-01' })
    e = con(e, bizum('b1', 'gasolina', -1500, '2026-11-02'))
    const [c] = sugerencias(e.movimientos[0]!, e)
    expect(c).toMatchObject({ motivo: 'concepto' })
    e = asignarMovimiento(e, 'b1', ids.Luis!, undefined, c!.deuda!.id)
    expect(saldoPersona(e, ids.Luis!)).toBe(0)
  })

  it('sin deuda concreta (asignación a mano) no hay redondeo', async () => {
    const { asignarMovimiento } = await import('../src/deudas/operaciones')
    let { e, ids } = personas(['Ana'])
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 495, concepto: 'Café', fecha: '2026-11-01' })
    e = con(e, bizum('b1', 'x', 500, '2026-11-02'))
    e = asignarMovimiento(e, 'b1', ids.Ana!)
    expect(saldoPersona(e, ids.Ana!)).toBe(-5)
  })

  it('grupo: Bizum redondeados (15 por 14,20) también cuentan y quedan al día', () => {
    let { e, ids } = personas(['Ana', 'Pablo'])
    e = crearDeudasGrupo(e, {
      personaIds: [ids.Ana!, ids.Pablo!], importes: [1420, 1420], direccion: 'me_debe', concepto: 'Cena', fecha: '2026-11-06',
    })
    e = con(e, bizum('b1', 'cena', 1500, '2026-11-07'), bizum('b2', 'toma', 1420, '2026-11-07'))
    const p = preguntasGrupo(e)[0]!
    expect(p.movimientos).toHaveLength(2)
    e = asignarGrupo(e, p, [])
    expect(saldoPersona(e, ids.Ana!)).toBe(0)
    expect(saldoPersona(e, ids.Pablo!)).toBe(0)
  })
})

describe('saldar el balance total con una persona', () => {
  async function cruzadas() {
    let { e, ids } = personas(['Ana'])
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 3000, concepto: 'Concierto', fecha: '2026-11-01' })
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 1000, concepto: 'Taxi', fecha: '2026-11-02' })
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'le_debo', importe: 2200, concepto: 'Compra', fecha: '2026-11-03' })
    return { e, ids }
  }

  it('te debe 30 + 10 y le debes 22 → un Bizum de 18 propone saldar todo', async () => {
    const { saldarConMovimiento } = await import('../src/deudas/operaciones')
    const { desglosePersona } = await import('../src/deudas/saldos')
    let { e, ids } = await cruzadas()
    expect(saldoPersona(e, ids.Ana!)).toBe(1800)
    expect(desglosePersona(e, ids.Ana!)).toEqual({ meDebe: 4000, leDebo: 2200, pagado: 0 })
    e = con(e, bizum('b1', 'te debo esto', 1800, '2026-11-05'))
    const [c] = sugerencias(e.movimientos[0]!, e)
    expect(c).toMatchObject({ fuerza: 'debil', motivo: 'importe', saldarTodo: true })
    expect(c!.deuda).toBeUndefined()
    e = saldarConMovimiento(e, 'b1', ids.Ana!)
    expect(saldoPersona(e, ids.Ana!)).toBe(0)
    expect(e.pagos).toHaveLength(1) // exacto: sin redondeo
  })

  it('con unos céntimos de diferencia (18 por 17,95) también queda al día', async () => {
    const { saldarConMovimiento } = await import('../src/deudas/operaciones')
    let { e, ids } = await cruzadas()
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'le_debo', importe: 5, concepto: 'Chicle', fecha: '2026-11-03' })
    e = con(e, bizum('b1', 'toma', 1800, '2026-11-05'))
    const [c] = sugerencias(e.movimientos[0]!, e)
    expect(c?.saldarTodo).toBe(true)
    e = saldarConMovimiento(e, 'b1', ids.Ana!)
    expect(saldoPersona(e, ids.Ana!)).toBe(0)
    expect(e.pagos.find((p) => p.redondeoDe === 'b1')?.importe).toBe(-5)
  })

  it('si el Bizum es justo una deuda concreta, se prefiere esa deuda', async () => {
    let { e } = await cruzadas()
    e = con(e, bizum('b1', 'x', 1000, '2026-11-05'))
    const [c] = sugerencias(e.movimientos[0]!, e)
    expect(c?.saldarTodo).toBeUndefined()
    expect(c?.deuda?.concepto).toBe('Taxi')
  })

  it('una sola deuda: no hace falta «saldar todo»', async () => {
    let { e, ids } = personas(['Ana'])
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 495, concepto: 'Café', fecha: '2026-11-01' })
    e = con(e, bizum('b1', 'x', 500, '2026-11-02'))
    const [c] = sugerencias(e.movimientos[0]!, e)
    expect(c?.saldarTodo).toBeUndefined()
    expect(c?.deuda?.concepto).toBe('Café')
  })
})

describe('desglose desde la última vez en paz', () => {
  it('no cuenta deudas ya saldadas antes', async () => {
    const { desglosePersona } = await import('../src/deudas/saldos')
    const { asignarMovimiento } = await import('../src/deudas/operaciones')
    let { e, ids } = personas(['Ana'])
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 1500, concepto: 'Cena', fecha: '2026-11-01' })
    e = con(e, bizum('b1', 'cena', 1500, '2026-11-02'))
    e = asignarMovimiento(e, 'b1', ids.Ana!)
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 3000, concepto: 'Concierto', fecha: '2026-11-05' })
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'le_debo', importe: 2200, concepto: 'Compra', fecha: '2026-11-06' })
    expect(desglosePersona(e, ids.Ana!)).toEqual({ meDebe: 3000, leDebo: 2200, pagado: 0 })
  })
})

describe('sincronizar asignaciones con redondeo', () => {
  async function base() {
    const { sellar } = await import('../src/copias/fusion')
    let { e, ids } = personas(['Ana', 'Pablo'])
    e = crearDeuda(e, { personaId: ids.Ana!, direccion: 'me_debe', importe: 495, concepto: 'Café', fecha: '2026-11-01' })
    e = crearDeuda(e, { personaId: ids.Pablo!, direccion: 'me_debe', importe: 480, concepto: 'Té', fecha: '2026-11-01' })
    e = con(e, bizum('b1', 'toma', 500, '2026-11-02'))
    return { e: sellar(estadoInicial(), e, '2026-11-02T10:00:00.000Z'), ids }
  }

  it('la misma asignación en los dos dispositivos deja un solo redondeo', async () => {
    const { sellar, fusionarEstados } = await import('../src/copias/fusion')
    const { asignarMovimiento } = await import('../src/deudas/operaciones')
    const { e, ids } = await base()
    const cafe = e.deudas.find((d) => d.concepto === 'Café')!.id
    const movil = sellar(e, asignarMovimiento(e, 'b1', ids.Ana!, undefined, cafe), '2026-11-03T10:00:00.000Z')
    const pc = sellar(e, asignarMovimiento(e, 'b1', ids.Ana!, undefined, cafe), '2026-11-03T11:00:00.000Z')
    for (const f of [fusionarEstados(movil, pc), fusionarEstados(pc, movil)]) {
      expect(saldoPersona(f, ids.Ana!)).toBe(0)
      expect(f.pagos.filter((p) => p.redondeoDe === 'b1')).toHaveLength(1)
    }
  })

  it('si el otro dispositivo lo asignó después a otra persona, el redondeo antiguo desaparece', async () => {
    const { sellar, fusionarEstados } = await import('../src/copias/fusion')
    const { asignarMovimiento } = await import('../src/deudas/operaciones')
    const { e, ids } = await base()
    const cafe = e.deudas.find((d) => d.concepto === 'Café')!.id
    const te = e.deudas.find((d) => d.concepto === 'Té')!.id
    const movil = sellar(e, asignarMovimiento(e, 'b1', ids.Ana!, undefined, cafe), '2026-11-03T10:00:00.000Z')
    const pc = sellar(e, asignarMovimiento(e, 'b1', ids.Pablo!, undefined, te), '2026-11-03T11:00:00.000Z')
    for (const f of [fusionarEstados(movil, pc), fusionarEstados(pc, movil)]) {
      expect(saldoPersona(f, ids.Ana!)).toBe(495) // Ana sigue debiendo su café
      expect(saldoPersona(f, ids.Pablo!)).toBe(0) // Pablo pagó 5,00 por 4,80: redondeo de 0,20
      expect(f.pagos.filter((p) => p.redondeoDe === 'b1').map((p) => p.personaId)).toEqual([ids.Pablo])
    }
  })

  it('saldar todo en los dos dispositivos tampoco duplica el ajuste', async () => {
    const { sellar, fusionarEstados } = await import('../src/copias/fusion')
    const { saldarConMovimiento } = await import('../src/deudas/operaciones')
    const { e, ids } = await base()
    const movil = sellar(e, saldarConMovimiento(e, 'b1', ids.Ana!), '2026-11-03T10:00:00.000Z')
    const pc = sellar(e, saldarConMovimiento(e, 'b1', ids.Ana!), '2026-11-03T11:00:00.000Z')
    const f = fusionarEstados(movil, pc)
    expect(saldoPersona(f, ids.Ana!)).toBe(0)
    expect(f.pagos.filter((p) => p.redondeoDe === 'b1')).toHaveLength(1)
  })
})
