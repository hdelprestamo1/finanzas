// Sincronización entre dispositivos: sellos de cambio y fusión de estados.
//
// - `sellar`: tras cada cambio hecho por el usuario, marca con la hora actual los
//   elementos que han cambiado y apunta los que se han borrado. Funciona comparando
//   objetos: todas las operaciones de la app crean un objeto nuevo solo para lo que cambia.
// - `fusionarEstados`: junta los datos de dos dispositivos elemento a elemento. Si un
//   mismo elemento cambió en los dos, gana el cambio más reciente; lo borrado en uno
//   no reaparece por estar en el otro.

import type { EstadoApp, Movimiento, Pago } from '../estado/tipos'
import { CAT } from '../categorias/porDefecto'
import { reclasificar } from '../categorias/clasificar'
import { ordenarPorCadena } from '../importador/orden'

const COLECCIONES = [
  'movimientos',
  'categorias',
  'reglas',
  'personas',
  'deudas',
  'pagos',
  'importaciones',
] as const
type Coleccion = (typeof COLECCIONES)[number]
type Elemento = { id: string; modificado?: string }

const claveBorrado = (c: Coleccion, id: string) => `${c}:${id}`

/** Marca lo que cambió entre `anterior` y `nuevo` (cambio hecho por el usuario en este dispositivo). */
export function sellar(anterior: EstadoApp, nuevo: EstadoApp, ahora: string): EstadoApp {
  const borrados = { ...(nuevo.borrados ?? anterior.borrados ?? {}) }
  const resultado: EstadoApp = { ...nuevo }

  for (const c of COLECCIONES) {
    const antes = new Map((anterior[c] as Elemento[]).map((x) => [x.id, x]))
    const despues = nuevo[c] as Elemento[]
    const ids = new Set<string>()
    let cambia = false
    const sellados = despues.map((x) => {
      ids.add(x.id)
      if (antes.get(x.id) === x) return x
      cambia = true
      delete borrados[claveBorrado(c, x.id)] // vuelve a existir
      return { ...x, modificado: ahora }
    })
    for (const id of antes.keys()) if (!ids.has(id)) borrados[claveBorrado(c, id)] = ahora
    if (cambia) (resultado as Record<Coleccion, Elemento[]>)[c] = sellados
  }
  if (nuevo.ajustes !== anterior.ajustes) resultado.ajustes = { ...nuevo.ajustes, modificado: ahora }
  resultado.borrados = borrados
  return resultado
}

const masReciente = (a?: string, b?: string) => (a ?? '') >= (b ?? '')

/** Junta los datos de este dispositivo (`local`) con los de otro (`remoto`). */
export function fusionarEstados(local: EstadoApp, remoto: EstadoApp): EstadoApp {
  // Borrados de los dos: gana la fecha más reciente.
  const borrados: Record<string, string> = { ...(remoto.borrados ?? {}) }
  for (const [k, f] of Object.entries(local.borrados ?? {})) {
    if (!borrados[k] || f > borrados[k]!) borrados[k] = f
  }

  const unir = <T extends Elemento>(c: Coleccion, a: readonly T[], b: readonly T[]): T[] => {
    const mapa = new Map<string, T>()
    for (const x of b) mapa.set(x.id, x)
    for (const x of a) {
      const otro = mapa.get(x.id)
      if (!otro || masReciente(x.modificado, otro.modificado)) mapa.set(x.id, x) // a igualdad, el local
    }
    // Lo borrado después de su último cambio no vuelve.
    return [...mapa.values()].filter((x) => {
      const borrado = borrados[claveBorrado(c, x.id)]
      return !borrado || borrado < (x.modificado ?? '')
    })
  }

  let pagos = unir('pagos', local.pagos, remoto.pagos)
  // Un movimiento solo puede estar vinculado a un pago: si los dos dispositivos lo
  // asignaron a la vez, se queda el más reciente.
  const porMovimiento = new Map<string, Pago>()
  for (const p of pagos) {
    if (!p.movimientoId) continue
    const otro = porMovimiento.get(p.movimientoId)
    if (!otro || masReciente(p.modificado, otro.modificado)) {
      if (otro) borrados[claveBorrado('pagos', otro.id)] = otro.modificado ?? ''
      porMovimiento.set(p.movimientoId, p)
    } else {
      borrados[claveBorrado('pagos', p.id)] = p.modificado ?? ''
    }
  }
  // Los ajustes de redondeo (`redondeoDe`) nacen en la misma operación que el pago del
  // movimiento: mismo sello y misma persona. Solo vale el del pago que se ha quedado; los
  // del otro dispositivo (o de una asignación ya sustituida) se descartan y no vuelven.
  const redondeoValido = (p: Pago) => {
    const pago = porMovimiento.get(p.redondeoDe!)
    return !!pago && pago.personaId === p.personaId && (pago.modificado ?? '') === (p.modificado ?? '')
  }
  pagos = pagos.filter((p) => {
    if (p.movimientoId) return porMovimiento.get(p.movimientoId) === p
    if (p.redondeoDe === undefined || redondeoValido(p)) return true
    borrados[claveBorrado('pagos', p.id)] = p.modificado ?? ''
    return false
  })

  const categorias = unir('categorias', local.categorias, remoto.categorias)
  const reglas = unir('reglas', local.reglas, remoto.reglas)
  const existeCategoria = new Set(categorias.map((c) => c.id))

  // Movimientos: persona según su pago y categoría válida (si la borraron en el otro).
  let movimientos: Movimiento[] = unir('movimientos', local.movimientos, remoto.movimientos).map((m) => {
    let x = m
    const pago = porMovimiento.get(m.id)
    if (pago && x.personaId !== pago.personaId) x = { ...x, personaId: pago.personaId }
    if (!pago && x.personaId !== undefined) {
      const { personaId: _quitado, ...resto } = x
      x = resto
    }
    if (!existeCategoria.has(x.categoriaId)) {
      x = { ...x, categoriaId: x.importe > 0 ? CAT.otrosIngresos : CAT.otrosGastos }
    }
    return x
  })
  movimientos = reclasificar(ordenarPorCadena(movimientos), reglas, categorias)

  const ultimaCopia = [local.ultimaCopia, remoto.ultimaCopia].filter(Boolean).sort().pop()
  const fusionado: EstadoApp = {
    version: 1,
    ajustes: masReciente(local.ajustes.modificado, remoto.ajustes.modificado) ? local.ajustes : remoto.ajustes,
    movimientos,
    categorias,
    reglas,
    personas: unir('personas', local.personas, remoto.personas),
    deudas: unir('deudas', local.deudas, remoto.deudas),
    pagos,
    importaciones: unir('importaciones', local.importaciones, remoto.importaciones),
    descartados: [...new Set([...(local.descartados ?? []), ...(remoto.descartados ?? [])])],
    migraciones: [...new Set([...(local.migraciones ?? []), ...(remoto.migraciones ?? [])])],
    borrados,
  }
  if (ultimaCopia) fusionado.ultimaCopia = ultimaCopia
  return fusionado
}

/** Resumen de lo que aporta la fusión (para mostrarlo al usuario). */
export function diferencias(antes: EstadoApp, despues: EstadoApp) {
  const contar = (c: Coleccion) => {
    const ids = new Set((antes[c] as Elemento[]).map((x) => x.id))
    return (despues[c] as Elemento[]).filter((x) => !ids.has(x.id)).length
  }
  return {
    movimientos: contar('movimientos'),
    deudas: contar('deudas'),
    pagos: contar('pagos'),
    personas: contar('personas'),
  }
}
