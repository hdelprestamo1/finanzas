// Deudas y pagos (§10.2, §10.3). Funciones puras EstadoApp → EstadoApp.
import type { Deuda, EstadoApp, Pago } from '../estado/tipos'
import { agregarAlias } from '../personas/operaciones'
import { saldoPersona } from './saldos'

export function crearDeuda(
  estado: EstadoApp,
  datos: Pick<Deuda, 'personaId' | 'direccion' | 'importe' | 'concepto' | 'fecha'>,
): EstadoApp {
  if (!Number.isInteger(datos.importe) || datos.importe <= 0) throw new Error('Importe no válido')
  const deuda: Deuda = { id: crypto.randomUUID(), ...datos, concepto: datos.concepto.trim(), eliminada: false }
  return { ...estado, deudas: [...estado.deudas, deuda] }
}

/**
 * Reparte un gasto entre varias personas: una deuda por persona, con el mismo concepto,
 * fecha y `grupoId` (para luego reconocer juntos los Bizum de vuelta).
 */
export function crearDeudasGrupo(
  estado: EstadoApp,
  datos: { personaIds: string[]; importes: number[] } & Pick<Deuda, 'direccion' | 'concepto' | 'fecha'>,
): EstadoApp {
  if (datos.personaIds.length === 0 || datos.personaIds.length !== datos.importes.length) {
    throw new Error('Reparto no válido')
  }
  if (datos.importes.some((i) => !Number.isInteger(i) || i <= 0)) throw new Error('Importe no válido')
  const grupoId = crypto.randomUUID()
  const nuevas: Deuda[] = datos.personaIds.map((personaId, i) => ({
    id: crypto.randomUUID(),
    personaId,
    direccion: datos.direccion,
    importe: datos.importes[i]!,
    concepto: datos.concepto.trim(),
    fecha: datos.fecha,
    eliminada: false,
    grupoId,
  }))
  return { ...estado, deudas: [...estado.deudas, ...nuevas] }
}

/**
 * Parte un total en céntimos entre `personas` (más una parte para mí si `incluirme`).
 * Los céntimos que sobran se reparten de uno en uno entre las primeras personas.
 */
export function repartirImporte(total: number, personas: number, incluirme: boolean): number[] {
  const partes = personas + (incluirme ? 1 : 0)
  if (personas <= 0 || total <= 0) return []
  const base = Math.floor(total / partes)
  const resto = total - base * partes
  return Array.from({ length: personas }, (_, i) => base + (i < resto ? 1 : 0))
}

/**
 * Importe «casi igual»: el Bizum redondea la deuda (4,95 → 5,00; 14,20 → 15,00). Se admite una
 * diferencia menor de 1 € que además no pase del 25 % de la deuda (0,40 → 1,00 no cuenta).
 */
export function importeParecido(pagado: number, debido: number): boolean {
  const diferencia = Math.abs(pagado - debido)
  return diferencia === 0 || (diferencia < 100 && diferencia * 4 <= debido)
}

/** Eliminar a mano (con confirmación en la interfaz). Se marca, no se borra del historial interno. */
export function eliminarDeuda(estado: EstadoApp, deudaId: string): EstadoApp {
  return { ...estado, deudas: estado.deudas.map((d) => (d.id === deudaId ? { ...d, eliminada: true } : d)) }
}

/** Elimina un pago; si venía de un movimiento, el movimiento queda sin asignar. */
export function eliminarPago(estado: EstadoApp, pagoId: string): EstadoApp {
  const pago = estado.pagos.find((p) => p.id === pagoId)
  if (!pago) return estado
  return {
    ...estado,
    // Con el pago se va también su ajuste de redondeo, si lo tenía.
    pagos: estado.pagos.filter(
      (p) => p.id !== pagoId && !(pago.movimientoId && p.redondeoDe === pago.movimientoId),
    ),
    movimientos: pago.movimientoId
      ? estado.movimientos.map((m) => (m.id === pago.movimientoId ? sinPersona(m) : m))
      : estado.movimientos,
  }
}

/** «Marcar como saldada»: pago manual por el importe pendiente, sea cual sea el signo. */
export function marcarSaldada(estado: EstadoApp, personaId: string, fecha: string): EstadoApp {
  const saldo = saldoPersona(estado, personaId)
  if (saldo === 0) return estado
  const pago: Pago = { id: crypto.randomUUID(), personaId, importe: saldo, fecha, manual: true }
  return { ...estado, pagos: [...estado.pagos, pago] }
}

/**
 * Asigna un movimiento del banco a una persona creando un Pago vinculado
 * (un movimiento solo puede estar vinculado a un pago: si ya lo estaba, se sustituye).
 * Opcionalmente recuerda `alias` («'[texto]' es de [persona]»).
 */
export function asignarMovimiento(
  estado: EstadoApp,
  movimientoId: string,
  personaId: string,
  alias?: string,
  deudaId?: string,
): EstadoApp {
  const m = estado.movimientos.find((x) => x.id === movimientoId)
  if (!m) return estado
  const pago: Pago = {
    id: crypto.randomUUID(),
    personaId,
    movimientoId,
    importe: m.importe, // + me paga (recibido), − le pago (enviado)
    fecha: m.fecha,
    manual: false,
    ...(deudaId ? { deudaId } : {}),
  }
  // Si paga una deuda concreta con unos céntimos de diferencia (4,95 → 5,00), la diferencia
  // se da por redondeo para que no quede «le debes 0,05 €».
  const deuda = deudaId ? estado.deudas.find((d) => d.id === deudaId) : undefined
  const diferencia = deuda ? deuda.importe - Math.abs(m.importe) : 0
  const redondeo: Pago[] =
    deuda && diferencia !== 0 && importeParecido(Math.abs(m.importe), deuda.importe)
      ? [
          {
            id: crypto.randomUUID(),
            personaId,
            deudaId,
            redondeoDe: movimientoId,
            importe: Math.sign(m.importe) * diferencia,
            fecha: m.fecha,
            manual: true,
          },
        ]
      : []
  let nuevo: EstadoApp = {
    ...estado,
    pagos: [
      ...estado.pagos.filter((p) => p.movimientoId !== movimientoId && p.redondeoDe !== movimientoId),
      pago,
      ...redondeo,
    ],
    movimientos: estado.movimientos.map((x) => (x.id === movimientoId ? { ...x, personaId } : x)),
    descartados: (estado.descartados ?? []).filter((id) => id !== movimientoId),
  }
  if (alias) nuevo = agregarAlias(nuevo, personaId, alias)
  return nuevo
}

/** Quita la asignación de un movimiento (y su pago). */
export function desasignarMovimiento(estado: EstadoApp, movimientoId: string): EstadoApp {
  return {
    ...estado,
    pagos: estado.pagos.filter((p) => p.movimientoId !== movimientoId && p.redondeoDe !== movimientoId),
    movimientos: estado.movimientos.map((m) => (m.id === movimientoId ? sinPersona(m) : m)),
  }
}

/** «No» en una pregunta, o «Descartar» en Bizum sin asignar: no volver a preguntar. */
export function descartarMovimiento(estado: EstadoApp, movimientoId: string): EstadoApp {
  const descartados = estado.descartados ?? []
  if (descartados.includes(movimientoId)) return estado
  return { ...estado, descartados: [...descartados, movimientoId] }
}

function sinPersona<T extends { personaId?: string }>(m: T): T {
  const { personaId: _quitado, ...resto } = m
  return resto as T
}

/**
 * Asigna un movimiento que paga TODO lo pendiente con una persona (el balance neto de lo que
 * te debe y lo que le debes). Si quedan unos céntimos por redondeo (18,00 por 17,95), se
 * apuntan como redondeo para que quede al día.
 */
export function saldarConMovimiento(estado: EstadoApp, movimientoId: string, personaId: string): EstadoApp {
  let e = asignarMovimiento(estado, movimientoId, personaId)
  const m = e.movimientos.find((x) => x.id === movimientoId)
  const resto = saldoPersona(e, personaId)
  if (!m || resto === 0) return e
  const antes = Math.abs(saldoPersona(estado, personaId))
  if (!importeParecido(Math.abs(m.importe), antes)) return e
  const ajuste: Pago = {
    id: crypto.randomUUID(),
    personaId,
    redondeoDe: movimientoId,
    importe: resto, // deja el saldo exactamente en 0
    fecha: m.fecha,
    manual: true,
  }
  return { ...e, pagos: [...e.pagos, ajuste] }
}
