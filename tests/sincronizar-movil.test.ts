import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { nombreCopiaFija, sincronizacionPendiente } from '../src/copias/movil'
import { borrarTodo, guardarUltimaSincronizacion, leerUltimaSincronizacion } from '../src/seguridad/boveda'

describe('sincronizar desde el móvil', () => {
  it('el archivo se llama siempre igual y distinto en cada dispositivo', () => {
    expect(nombreCopiaFija('movil')).toBe('finanzas-movil.finanzas')
    expect(nombreCopiaFija('ordenador')).toBe('finanzas-ordenador.finanzas')
  })

  it('avisa al pasar un día, y nunca a quien no ha sincronizado', () => {
    const ahora = Date.parse('2026-12-30T10:00:00Z')
    expect(sincronizacionPendiente(null, ahora)).toBe(false)
    expect(sincronizacionPendiente('2026-12-29T10:00:01Z', ahora)).toBe(false)
    expect(sincronizacionPendiente('2026-12-29T10:00:00Z', ahora)).toBe(true)
  })

  it('la fecha se guarda en este dispositivo y se borra con todo lo demás', async () => {
    expect(await leerUltimaSincronizacion()).toBeNull()
    await guardarUltimaSincronizacion('2026-12-29T10:00:00Z')
    expect(await leerUltimaSincronizacion()).toBe('2026-12-29T10:00:00Z')
    await borrarTodo()
    expect(await leerUltimaSincronizacion()).toBeNull()
  })
})
