import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { estadoInicial } from '../src/estado/tipos'

// Autenticador simulado (Face ID / Windows Hello): cada passkey tiene un secreto propio
// y el PRF es determinista para la misma passkey y la misma sal, como el real.
const secretos = new Map<string, Uint8Array>()
let cancelar = false
let sinPrf = false
const clave = (b: Uint8Array) => Array.from(b).join(',')

vi.mock('../src/seguridad/biometria', async (original) => {
  const real = await original<typeof import('../src/seguridad/biometria')>()
  const prf = async (id: Uint8Array, sal: Uint8Array) => {
    const datos = new Uint8Array([...secretos.get(clave(id))!, ...sal])
    return new Uint8Array(await crypto.subtle.digest('SHA-256', datos))
  }
  return {
    ...real,
    crearCredencial: vi.fn(async () => {
      if (sinPrf) throw new real.BiometriaNoSoportada()
      const id = crypto.getRandomValues(new Uint8Array(16))
      secretos.set(clave(id), crypto.getRandomValues(new Uint8Array(32)))
      return { id, prf: null as Uint8Array | null } // fuerza el camino de evaluarPrf
    }),
    evaluarPrf: vi.fn(async (id: Uint8Array, sal: Uint8Array) => {
      if (cancelar) throw Object.assign(new Error('cancelado'), { name: 'NotAllowedError' })
      return prf(id, sal)
    }),
  }
})

const {
  activarBiometria,
  biometriaActivada,
  borrarTodo,
  cambiarContrasena,
  crearBoveda,
  desactivarBiometria,
  desbloquear,
  desbloquearConBiometria,
  ContrasenaIncorrecta,
} = await import('../src/seguridad/boveda')
const { BiometriaNoSoportada } = await import('../src/seguridad/biometria')

const ITER = 1_000
const CONTRASENA = 'mi frase secreta'
const conDatos = () => ({ ...estadoInicial(), ultimaCopia: '2026-12-01T10:00:00.000Z' })

beforeEach(async () => {
  await borrarTodo()
  cancelar = false
  sinPrf = false
})

describe('desbloqueo con biometría', () => {
  it('activar y desbloquear sin escribir la contraseña', async () => {
    await crearBoveda(CONTRASENA, conDatos(), ITER)
    expect(await biometriaActivada()).toBe(false)
    await activarBiometria(CONTRASENA)
    expect(await biometriaActivada()).toBe(true)
    const { estado } = await desbloquearConBiometria()
    expect(estado).toEqual(conDatos())
  })

  it('no se activa con una contraseña incorrecta', async () => {
    await crearBoveda(CONTRASENA, conDatos(), ITER)
    await expect(activarBiometria('otra frase mala')).rejects.toBeInstanceOf(ContrasenaIncorrecta)
    expect(await biometriaActivada()).toBe(false)
  })

  it('si el dispositivo no tiene PRF, se avisa y no se activa', async () => {
    await crearBoveda(CONTRASENA, conDatos(), ITER)
    sinPrf = true
    await expect(activarBiometria(CONTRASENA)).rejects.toBeInstanceOf(BiometriaNoSoportada)
    expect(await biometriaActivada()).toBe(false)
  })

  it('cancelar Face ID no abre nada (y la contraseña sigue sirviendo)', async () => {
    await crearBoveda(CONTRASENA, conDatos(), ITER)
    await activarBiometria(CONTRASENA)
    cancelar = true
    await expect(desbloquearConBiometria()).rejects.toThrow()
    expect((await desbloquear(CONTRASENA)).estado).toEqual(conDatos())
  })

  it('cambiar la contraseña desactiva la biometría', async () => {
    await crearBoveda(CONTRASENA, conDatos(), ITER)
    await activarBiometria(CONTRASENA)
    await cambiarContrasena(CONTRASENA, 'otra frase más larga', conDatos(), ITER)
    expect(await biometriaActivada()).toBe(false)
    await expect(desbloquearConBiometria()).rejects.toBeInstanceOf(BiometriaNoSoportada)
  })

  it('el secreto de otra passkey no sirve', async () => {
    await crearBoveda(CONTRASENA, conDatos(), ITER)
    await activarBiometria(CONTRASENA)
    for (const k of secretos.keys()) secretos.set(k, new Uint8Array(32)) // otro secreto
    await expect(desbloquearConBiometria()).rejects.toBeInstanceOf(BiometriaNoSoportada)
  })

  it('desactivar a mano', async () => {
    await crearBoveda(CONTRASENA, conDatos(), ITER)
    await activarBiometria(CONTRASENA)
    await desactivarBiometria()
    expect(await biometriaActivada()).toBe(false)
  })

  it('lo guardado no contiene la clave ni la contraseña en claro', async () => {
    await crearBoveda(CONTRASENA, conDatos(), ITER)
    await activarBiometria(CONTRASENA)
    const crudo = await new Promise<unknown>((ok) => {
      const p = indexedDB.open('finanzas')
      p.onsuccess = () => {
        const g = p.result.transaction('boveda').objectStore('boveda').get('biometria')
        g.onsuccess = () => ok(g.result)
      }
    })
    const texto = JSON.stringify(crudo, (_, v) => (v instanceof Uint8Array ? Array.from(v) : v))
    expect(texto).not.toContain(CONTRASENA)
    expect(Object.keys(crudo as object).sort()).toEqual(['envuelto', 'idCredencial', 'salBoveda', 'salPrf'])
  })
})
