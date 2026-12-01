import { describe, expect, it } from 'vitest'

// __APP_VERSION__ lo inyecta Vite en el build; en los tests se define aquí.
;(globalThis as { __APP_VERSION__?: string }).__APP_VERSION__ = '0.8.0'
const { compararVersiones } = await import('../src/actualizaciones')

describe('compararVersiones', () => {
  it('ordena por mayor, menor y parche', () => {
    expect(compararVersiones('0.8.0', '0.7.2')).toBeGreaterThan(0)
    expect(compararVersiones('0.7.10', '0.7.9')).toBeGreaterThan(0) // no es orden alfabético
    expect(compararVersiones('1.0.0', '0.99.99')).toBeGreaterThan(0)
    expect(compararVersiones('0.8.0', '0.8.0')).toBe(0)
    expect(compararVersiones('0.7.2', '0.8.0')).toBeLessThan(0)
    expect(compararVersiones('0.8', '0.8.0')).toBe(0)
  })
})
