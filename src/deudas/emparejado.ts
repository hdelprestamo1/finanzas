// Emparejado de Bizum y transferencias con deudas (§10.3). SIEMPRE pide confirmación:
// estas funciones solo proponen; asignar lo hace el usuario.
//
// Recibidos (importe > 0) → candidatas: personas que te deben (saldo > 0).
// Enviados  (importe < 0) → candidatas: personas a las que debes (saldo < 0).
//   1. Sugerencia FUERTE si:
//      - el nombre detectado en el concepto o alguna palabra del texto libre coincide
//        (palabra completa) con el nombre de la persona o con uno de sus alias, o
//      - el texto del Bizum comparte palabras con el concepto de una deuda suya abierta
//        («cervezas» ↔ «Cervezas jueves»).
//      Las palabras de Ajustes.miNombre se ignoran.
//   2. Si no hay ninguna fuerte: sugerencia DÉBIL si el importe coincide exactamente con lo
//      pendiente de UNA sola persona, o con una deuda abierta concreta de UNA sola persona.
//   3. Si no, no se pregunta.
// Solo se consideran movimientos posteriores o iguales a la primera deuda de la persona
// (un Bizum anterior a la deuda no puede ser su pago).
//
// Pagos de grupo: un gasto repartido entre varias personas (deudas con el mismo grupoId).
// Como el Bizum casi nunca dice quién lo envía, los Bizum recibidos con el importe de una
// de esas deudas (y el concepto parecido, o en los días siguientes) se juntan en UNA
// pregunta: «Han llegado 3 de 4 pagos de la cena. ¿Quién falta?».

import type { Deuda, EstadoApp, Movimiento, Persona } from '../estado/tipos'
import { contienePalabras } from '../categorias/clasificar'
import { normalizar, palabras } from '../utilidades/texto'
import { saldos } from './saldos'
import { asignarMovimiento, importeParecido } from './operaciones'

export { importeParecido }

export const DIAS_BIZUM_SIN_ASIGNAR = 60
/** Días tras la deuda en los que un Bizum puede ser su pago. */
export const DIAS_PAGO_DEUDA = 60
/** Sin concepto parecido, un pago de grupo solo se reconoce si llega en estos días. */
const DIAS_GRUPO_SIN_CONCEPTO = 14
const LONGITUD_MINIMA_NOMBRE = 3
const PALABRAS_VACIAS = new Set([
  'DE', 'DEL', 'LA', 'EL', 'LOS', 'LAS', 'UN', 'UNA', 'UNOS', 'CON', 'POR', 'PARA', 'QUE', 'MAS', 'AL', 'EN', 'Y', 'TU', 'MI',
  'BIZUM', 'PAGO', 'ENVIO', 'DINERO', 'GRACIAS',
])

/** La deuda de la lista con el importe más cercano (exacto primero), si alguna se parece. */
function masCercana(deudas: Deuda[], importe: number): Deuda | undefined {
  return deudas
    .filter((d) => importeParecido(importe, d.importe))
    .sort((a, b) => Math.abs(a.importe - importe) - Math.abs(b.importe - importe))[0]
}

export type Motivo = 'alias' | 'nombre' | 'concepto' | 'importe'

export interface Candidato {
  persona: Persona
  saldo: number
  fuerza: 'fuerte' | 'debil'
  motivo: Motivo
  /** Deuda concreta con la que coincide (concepto o importe), si la hay. */
  deuda?: Deuda
  /**
   * El importe coincide (o casi) con el balance TOTAL con esa persona, sumando lo que te debe
   * y restando lo que le debes: aceptar salda todo (con redondeo de céntimos si hace falta).
   */
  saldarTodo?: boolean
}

/**
 * ¿El movimiento salda el balance total mejor que la deuda concreta encontrada?
 * (Te debe 30 + 10 y le debes 22 → balance 18: un Bizum de 18 lo salda todo.)
 */
function conSaldarTodo(c: Candidato, importe: number): Candidato {
  const balance = Math.abs(c.saldo)
  if (!importeParecido(importe, balance)) return c
  // Si una deuda concreta encaja igual de bien (o es todo lo pendiente), se queda esa.
  if (c.deuda && Math.abs(c.deuda.importe - importe) <= Math.abs(balance - importe)) return c
  const { deuda: _deuda, ...resto } = c
  return { ...resto, saldarTodo: true }
}

export interface Pregunta {
  movimiento: Movimiento
  candidatos: Candidato[] // ordenados: el más probable primero
}

export interface PreguntaGrupo {
  grupoId: string
  concepto: string
  fecha: string
  /** Todas las deudas del grupo (para mostrar a cuántos se repartió). */
  total: number
  /** Deudas del grupo aún sin pagar. */
  pendientes: Deuda[]
  /** Bizum recibidos que parecen pagos de este grupo (como mucho, uno por deuda pendiente). */
  movimientos: Movimiento[]
}

/** ¿El movimiento puede ser un pago entre personas y está pendiente de decidir? */
export function esEmparejable(m: Movimiento, estado: EstadoApp): boolean {
  if (m.tipo !== 'bizum' && m.tipo !== 'transferencia') return false
  if (estado.pagos.some((p) => p.movimientoId === m.id)) return false
  return !(estado.descartados ?? []).includes(m.id)
}

/** Palabras del texto del movimiento, sin las del propio usuario. */
function palabrasDelMovimiento(m: Movimiento, miNombre: Set<string>): string[] {
  const texto = [m.nombreEnConcepto ?? '', m.textoLibre ?? ''].join(' ')
  return palabras(texto).filter((p) => !miNombre.has(p))
}

function textoDelMovimiento(m: Movimiento): string {
  return normalizar([m.nombreEnConcepto ?? '', m.textoLibre ?? ''].join(' '))
}

/** Palabras con significado, sin plural («CERVEZAS» → «CERVEZA»), para comparar conceptos. */
function raices(texto: string, miNombre: Set<string>): Set<string> {
  return new Set(
    palabras(texto)
      .filter((p) => p.length >= 3 && !PALABRAS_VACIAS.has(p) && !miNombre.has(p) && !/^\d+$/.test(p))
      .map((p) => (p.length > 4 && p.endsWith('S') ? p.slice(0, -1) : p)),
  )
}

function conceptoParecido(deuda: Deuda, delMovimiento: Set<string>, miNombre: Set<string>): boolean {
  for (const r of raices(deuda.concepto, miNombre)) if (delMovimiento.has(r)) return true
  return false
}

function coincidencia(
  m: Movimiento,
  persona: Persona,
  palabrasMov: string[],
  miNombre: Set<string>,
): 'alias' | 'nombre' | null {
  if (palabrasMov.length === 0) return null
  const texto = textoDelMovimiento(m)
  if (persona.aliasTexto.some((a) => contienePalabras(texto, a))) return 'alias'
  const delNombre = palabras(persona.nombre).filter(
    (p) => p.length >= LONGITUD_MINIMA_NOMBRE && !miNombre.has(p),
  )
  return delNombre.some((p) => palabrasMov.includes(p)) ? 'nombre' : null
}

function sumarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10)
}

/**
 * Deudas que aún pueden recibir un pago: no eliminadas, sin un pago vinculado a ellas y de
 * una persona cuyo saldo sigue en el mismo sentido (si ya está al día, ninguna lo está).
 */
function deudasAbiertas(estado: EstadoApp, mapaSaldos: Map<string, number>): Deuda[] {
  const pagadas = new Set(estado.pagos.map((p) => p.deudaId).filter(Boolean))
  return estado.deudas.filter((d) => {
    if (d.eliminada || pagadas.has(d.id)) return false
    const saldo = mapaSaldos.get(d.personaId) ?? 0
    return d.direccion === 'me_debe' ? saldo > 0 : saldo < 0
  })
}

/** ¿El movimiento puede pagar esta deuda por sentido y fecha? */
function compatible(m: Movimiento, d: Deuda): boolean {
  const sentido = m.importe > 0 ? 'me_debe' : 'le_debo'
  return d.direccion === sentido && m.fecha >= d.fecha && m.fecha <= sumarDias(d.fecha, DIAS_PAGO_DEUDA)
}

interface Contexto {
  mapa: Map<string, number>
  abiertas: Deuda[]
  primeraDeuda: Map<string, string>
  miNombre: Set<string>
}

function contexto(estado: EstadoApp): Contexto {
  const mapa = saldos(estado)
  const primeraDeuda = new Map<string, string>()
  for (const d of estado.deudas) {
    if (d.eliminada) continue
    const f = primeraDeuda.get(d.personaId)
    if (!f || d.fecha < f) primeraDeuda.set(d.personaId, d.fecha)
  }
  return {
    mapa,
    abiertas: deudasAbiertas(estado, mapa),
    primeraDeuda,
    miNombre: new Set(estado.ajustes.miNombre.flatMap((n) => palabras(n))),
  }
}

/** Sugerencias para un movimiento (vacío = no preguntar). */
export function sugerencias(m: Movimiento, estado: EstadoApp, ctx = contexto(estado)): Candidato[] {
  if (!esEmparejable(m, estado) || m.importe === 0) return []
  const recibido = m.importe > 0
  const importe = Math.abs(m.importe)
  const posibles = estado.personas
    .map((persona) => ({ persona, saldo: ctx.mapa.get(persona.id) ?? 0 }))
    .filter(({ persona, saldo }) => {
      const desde = ctx.primeraDeuda.get(persona.id)
      return (recibido ? saldo > 0 : saldo < 0) && desde !== undefined && m.fecha >= desde
    })
  if (posibles.length === 0) return []

  const palabrasMov = palabrasDelMovimiento(m, ctx.miNombre)
  const raicesMov = raices(textoDelMovimiento(m), ctx.miNombre)
  const deudasDe = (personaId: string) =>
    ctx.abiertas.filter((d) => d.personaId === personaId && compatible(m, d))

  const fuertes: Candidato[] = []
  for (const { persona, saldo } of posibles) {
    const suyas = deudasDe(persona.id)
    const porConcepto = suyas.filter((d) => conceptoParecido(d, raicesMov, ctx.miNombre))
    // La deuda más probable: concepto parecido y mismo importe, luego concepto, luego importe.
    const deuda = masCercana(porConcepto, importe) ?? porConcepto[0] ?? masCercana(suyas, importe)
    const motivo = coincidencia(m, persona, palabrasMov, ctx.miNombre) ?? (porConcepto.length ? 'concepto' : null)
    if (motivo) fuertes.push(conSaldarTodo({ persona, saldo, fuerza: 'fuerte', motivo, ...(deuda ? { deuda } : {}) }, importe))
  }
  if (fuertes.length) {
    const orden: Record<Motivo, number> = { alias: 0, nombre: 1, concepto: 2, importe: 3 }
    const cerca = (c: Candidato) => (c.deuda ? Math.abs(c.deuda.importe - importe) : 1e9)
    return fuertes.sort(
      (a, b) =>
        orden[a.motivo] - orden[b.motivo] ||
        cerca(a) - cerca(b) ||
        Math.abs(Math.abs(a.saldo) - importe) - Math.abs(Math.abs(b.saldo) - importe) ||
        a.persona.nombre.localeCompare(b.persona.nombre, 'es'),
    )
  }

  // Débil: el importe coincide con lo pendiente, o con una deuda concreta, de UNA sola persona.
  // Primero exacto; si nadie coincide exacto, casi igual (redondeos de céntimos).
  for (const parecido of [(a: number, b: number) => a === b, importeParecido]) {
    const encajan = posibles
      .map(({ persona, saldo }) => ({
        persona,
        saldo,
        deuda: deudasDe(persona.id)
          .filter((d) => parecido(importe, d.importe))
          .sort((a, b) => Math.abs(a.importe - importe) - Math.abs(b.importe - importe))[0],
      }))
      .filter(({ saldo, deuda }) => parecido(importe, Math.abs(saldo)) || deuda)
    if (encajan.length === 1) {
      const { persona, saldo, deuda } = encajan[0]!
      return [conSaldarTodo({ persona, saldo, fuerza: 'debil', motivo: 'importe', ...(deuda ? { deuda } : {}) }, importe)]
    }
    if (encajan.length > 1) return []
  }
  return []
}

/** Preguntas de pagos de grupo pendientes, de la más reciente a la más antigua. */
export function preguntasGrupo(estado: EstadoApp, ctx = contexto(estado)): PreguntaGrupo[] {
  const grupos = new Map<string, Deuda[]>()
  for (const d of estado.deudas) {
    if (!d.grupoId || d.eliminada || d.direccion !== 'me_debe') continue
    grupos.set(d.grupoId, [...(grupos.get(d.grupoId) ?? []), d])
  }
  const abiertas = new Set(ctx.abiertas.map((d) => d.id))
  const usados = new Set<string>()
  const preguntas: PreguntaGrupo[] = []

  // Del grupo más antiguo al más reciente: cada Bizum se usa para el primer grupo que encaja.
  const ordenados = [...grupos.entries()].sort((a, b) => (a[1][0]!.fecha < b[1][0]!.fecha ? -1 : 1))
  for (const [grupoId, deudas] of ordenados) {
    const pendientes = deudas.filter((d) => abiertas.has(d.id))
    if (pendientes.length === 0) continue
    const { concepto, fecha } = deudas[0]!
    const enGrupo = new Set(deudas.map((d) => d.personaId))
    const limiteSinConcepto = sumarDias(fecha, DIAS_GRUPO_SIN_CONCEPTO)

    const movimientos = estado.movimientos
      .filter((m) => {
        if (usados.has(m.id) || m.importe <= 0 || !esEmparejable(m, estado)) return false
        if (!pendientes.some((d) => importeParecido(m.importe, d.importe)) || !compatible(m, deudas[0]!)) return false
        // Si el nombre del Bizum es claramente de otra persona (fuera del grupo), no es de aquí.
        const deOtro = sugerencias(m, estado, ctx).some(
          (c) => (c.motivo === 'alias' || c.motivo === 'nombre') && !enGrupo.has(c.persona.id),
        )
        if (deOtro) return false
        const parecido = conceptoParecido(deudas[0]!, raices(textoDelMovimiento(m), ctx.miNombre), ctx.miNombre)
        return parecido || m.fecha <= limiteSinConcepto
      })
      .sort((a, b) => (a.fecha < b.fecha ? -1 : 1))
      .slice(0, pendientes.length)
    if (movimientos.length === 0) continue
    movimientos.forEach((m) => usados.add(m.id))
    preguntas.push({ grupoId, concepto, fecha, total: deudas.length, pendientes, movimientos })
  }
  return preguntas.reverse()
}

/** Preguntas pendientes (sin los Bizum que ya salen en una pregunta de grupo), de la más reciente a la más antigua. */
export function preguntasPendientes(estado: EstadoApp): Pregunta[] {
  const ctx = contexto(estado)
  const deGrupo = new Set(preguntasGrupo(estado, ctx).flatMap((g) => g.movimientos.map((m) => m.id)))
  const preguntas: Pregunta[] = []
  for (let i = estado.movimientos.length - 1; i >= 0; i--) {
    const movimiento = estado.movimientos[i]!
    if (deGrupo.has(movimiento.id)) continue
    const candidatos = sugerencias(movimiento, estado, ctx)
    if (candidatos.length) preguntas.push({ movimiento, candidatos })
  }
  return preguntas
}

/**
 * Responde una pregunta de grupo: `faltan` son las personas que aún no han pagado; los
 * Bizum se reparten entre las demás (primero por nombre o alias, luego por importe).
 */
export function asignarGrupo(estado: EstadoApp, pregunta: PreguntaGrupo, faltan: string[]): EstadoApp {
  const quedan = pregunta.pendientes.filter((d) => !faltan.includes(d.personaId))
  if (quedan.length !== pregunta.movimientos.length) throw new Error('Número de pagos no coincide')
  const ctx = contexto(estado)
  const libres = [...quedan]
  const parejas: [Movimiento, Deuda][] = []
  const tomar = (m: Movimiento, cumple: (d: Deuda) => boolean) => {
    const i = libres.findIndex(cumple)
    if (i < 0) return false
    parejas.push([m, libres.splice(i, 1)[0]!])
    return true
  }
  const resto: Movimiento[] = []
  for (const m of pregunta.movimientos) {
    const porNombre = new Set(
      sugerencias(m, estado, ctx)
        .filter((c) => c.motivo === 'alias' || c.motivo === 'nombre')
        .map((c) => c.persona.id),
    )
    if (!tomar(m, (d) => porNombre.has(d.personaId) && importeParecido(m.importe, d.importe))) resto.push(m)
  }
  // Exactos primero, luego los casi iguales y, si queda alguno, el que sea.
  const sinPareja: Movimiento[] = []
  for (const m of resto) if (!tomar(m, (d) => d.importe === m.importe)) sinPareja.push(m)
  for (const m of sinPareja) if (!tomar(m, (d) => importeParecido(m.importe, d.importe))) tomar(m, () => true)

  let e = estado
  for (const [m, d] of parejas) e = asignarMovimiento(e, m.id, d.personaId, undefined, d.id)
  return e
}

/**
 * «Bizum enviados sin asignar» de los últimos 60 días (§10.3): enviados, sin pago,
 * no descartados y sin sugerencia (los que tienen sugerencia ya salen como pregunta).
 */
export function bizumEnviadosSinAsignar(estado: EstadoApp, hoy: string): Movimiento[] {
  const limite = sumarDias(hoy, -DIAS_BIZUM_SIN_ASIGNAR)
  const ctx = contexto(estado)
  return estado.movimientos
    .filter(
      (m) =>
        m.tipo === 'bizum' &&
        m.importe < 0 &&
        m.fecha >= limite &&
        esEmparejable(m, estado) &&
        sugerencias(m, estado, ctx).length === 0,
    )
    .reverse()
}

/** Texto que se propone recordar como alias al asignar a otra persona. */
export function textoParaAlias(m: Movimiento): string | null {
  const t = (m.nombreEnConcepto ?? m.textoLibre ?? '').trim()
  return t ? normalizar(t) : null
}
