import 'fake-indexeddb/auto'
import { describe, expect, it } from 'vitest'
import { copiasSobrantes, nombreCopiaFija, sincronizacionPendiente } from '../src/copias/movil'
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

  it('de las copias del móvil solo se queda la más reciente, se llame como se llame', () => {
    const c = (nombre: string, creado: string, dispositivo = 'movil') => ({ nombre, creado, dispositivo })
    expect(
      copiasSobrantes([
        c('finanzas-movil.finanzas', '2026-12-29T22:49:00Z'),
        c('finanzas-movil 1.finanzas', '2026-12-29T23:07:00Z'),
        c('finanzas-movil-2026-12-01-2009.finanzas', '2026-12-01T19:09:00Z'),
      ]).sort(),
    ).toEqual(['finanzas-movil-2026-12-01-2009.finanzas', 'finanzas-movil.finanzas'])
  })

  it('no sobra nunca la única copia, ni las de otro tipo, renombradas o sin fecha válida', () => {
    const c = (nombre: string, creado: string, dispositivo = 'movil') => ({ nombre, creado, dispositivo })
    expect(copiasSobrantes([])).toEqual([])
    expect(copiasSobrantes([c('finanzas-movil.finanzas', '2026-01-01T00:00:00Z')])).toEqual([])
    expect(
      copiasSobrantes([
        c('finanzas-movil.finanzas', '2026-12-30T00:00:00Z'),
        c('finanzas-ordenador-2026-12-01.finanzas', '2026-12-01T00:00:00Z', 'ordenador'),
        c('guardar siempre.finanzas', '2026-12-01T00:00:00Z'),
        c('finanzas-movil 2.finanzas', 'sin fecha'),
      ]),
    ).toEqual([])
  })

  it('la fecha se guarda en este dispositivo y se borra con todo lo demás', async () => {
    expect(await leerUltimaSincronizacion()).toBeNull()
    await guardarUltimaSincronizacion('2026-12-29T10:00:00Z')
    expect(await leerUltimaSincronizacion()).toBe('2026-12-29T10:00:00Z')
    await borrarTodo()
    expect(await leerUltimaSincronizacion()).toBeNull()
  })
})
