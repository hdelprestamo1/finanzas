import { describe, expect, it } from 'vitest'
import { diasEntre, enRango } from '../src/utilidades/rango'

describe('rango de fechas', () => {
  it('incluye ambos extremos', () => {
    expect(enRango('2026-08-03', '2026-08-03', '2026-08-10')).toBe(true)
    expect(enRango('2026-08-10', '2026-08-03', '2026-08-10')).toBe(true)
    expect(enRango('2026-08-11', '2026-08-03', '2026-08-10')).toBe(false)
    expect(enRango('2026-08-02', '2026-08-03', '2026-08-10')).toBe(false)
  })
  it('extremos vacíos no limitan y el orden al revés se corrige', () => {
    expect(enRango('2020-01-01', '', '2026-08-10')).toBe(true)
    expect(enRango('2030-01-01', '2026-08-03', '')).toBe(true)
    expect(enRango('2026-08-05', '2026-08-10', '2026-08-03')).toBe(true)
  })
  it('cuenta los días', () => {
    expect(diasEntre('2026-08-03', '2026-08-10')).toBe(8)
    expect(diasEntre('2026-08-03', '2026-08-03')).toBe(1)
    expect(diasEntre('2026-03-28', '2026-03-30')).toBe(3)
  })
})
