// Compatibilidad de datos guardados: una copia cifrada creada con la v0.11.0 (datos y
// contraseña inventados) se tiene que seguir abriendo exactamente igual en versiones nuevas.
// Si este test falla, una versión nueva dejaría a alguien sin poder cargar sus copias.

import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import {
  ContrasenaIncorrecta,
  NecesitaContrasena,
  abrirCopia,
  leerCopia,
  type Sesion,
} from '../src/seguridad/boveda'
import { actualizarDatos } from '../src/estado/migraciones'
import { saldoPersona } from '../src/deudas/saldos'
import type { EstadoApp } from '../src/estado/tipos'

const CONTRASENA = 'contraseña de prueba v0.11' // solo para este archivo de prueba
const texto = readFileSync(new URL('./fixtures/copia-v0.11.0.finanzas', import.meta.url), 'utf8')
const esperado = JSON.parse(
  readFileSync(new URL('./fixtures/copia-v0.11.0.esperado.json', import.meta.url), 'utf8'),
) as EstadoApp

/** Sesión de otro dispositivo (otra sal): obliga a abrir la copia con la contraseña. */
const otraSesion = { sal: new Uint8Array(16), iteraciones: 1000 } as unknown as Sesion

describe('copias de la v0.11.0', () => {
  it('se leen y se descifran con la contraseña, idénticas', async () => {
    const archivo = leerCopia(texto)
    expect([archivo.formato, archivo.version, archivo.iteraciones, archivo.dispositivo]).toEqual([
      'finanzas-copia',
      1,
      1000,
      'ordenador',
    ])
    const estado = await abrirCopia(archivo, otraSesion, CONTRASENA)
    expect(estado).toEqual(esperado)
  })

  it('sin contraseña o con una incorrecta no se abren', async () => {
    const archivo = leerCopia(texto)
    await expect(abrirCopia(archivo, otraSesion)).rejects.toBeInstanceOf(NecesitaContrasena)
    await expect(abrirCopia(archivo, otraSesion, 'otra contraseña')).rejects.toBeInstanceOf(ContrasenaIncorrecta)
  })

  it('al cargarla, la puesta al día no altera los datos', async () => {
    const estado = await abrirCopia(leerCopia(texto), otraSesion, CONTRASENA)
    const { estado: actualizado, cambiado } = actualizarDatos(estado)
    expect(cambiado).toBe(false)
    expect(actualizado).toEqual(esperado)
    const ana = esperado.personas.find((p) => p.nombre === 'Ana Prueba')!
    expect(saldoPersona(actualizado, ana.id)).toMatchInlineSnapshot(`584`)
  })
})
