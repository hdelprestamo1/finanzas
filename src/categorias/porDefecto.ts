// Categorías por defecto (§9.1, más «Deporte» para gimnasios).
import type { Categoria, TipoMovimiento } from '../estado/tipos'

export const CAT = {
  supermercado: 'supermercado',
  comidaFuera: 'comida-fuera',
  ocio: 'ocio',
  transporte: 'transporte',
  viajes: 'viajes',
  gasolina: 'gasolina',
  suscripciones: 'suscripciones',
  ropa: 'ropa',
  salud: 'salud',
  deporte: 'deporte',
  hogar: 'hogar',
  educacion: 'educacion',
  bizumEnviado: 'bizum-enviado',
  transferenciasEnviadas: 'transferencias-enviadas',
  otrosGastos: 'otros-gastos',
  nomina: 'nomina',
  bizumRecibido: 'bizum-recibido',
  transferenciasRecibidas: 'transferencias-recibidas',
  devoluciones: 'devoluciones',
  otrosIngresos: 'otros-ingresos',
} as const

const G = 'gasto' as const
const I = 'ingreso' as const

/**
 * Colores de fábrica anteriores (≤ 0.8.0). Al desbloquear, las categorías que sigan con su
 * color de fábrica antiguo pasan al nuevo; las que el usuario cambió se respetan.
 */
export const COLORES_ANTERIORES: Record<string, string> = {
  [CAT.supermercado]: '#2e9e5b',
  [CAT.comidaFuera]: '#e07a2e',
  [CAT.ocio]: '#b04fc7',
  [CAT.transporte]: '#2f7fd1',
  [CAT.viajes]: '#1aa3a3',
  [CAT.gasolina]: '#8a6d3b',
  [CAT.suscripciones]: '#d14f7a',
  [CAT.ropa]: '#c9a227',
  [CAT.salud]: '#d64545',
  [CAT.deporte]: '#84cc16',
  [CAT.hogar]: '#6b8e23',
  [CAT.educacion]: '#4b5bd6',
  [CAT.bizumEnviado]: '#0f8b8d',
  [CAT.transferenciasEnviadas]: '#5d6d7e',
  [CAT.otrosGastos]: '#8a8f98',
  [CAT.nomina]: '#1f7a4d',
  [CAT.bizumRecibido]: '#14a37f',
  [CAT.transferenciasRecibidas]: '#3c8dbc',
  [CAT.devoluciones]: '#7cb342',
  [CAT.otrosIngresos]: '#9aa1ab',
}

// Paleta (v0.8.1): parte de los tonos elegidos por el usuario (menta, rosa, azul, cian) y
// reparte el resto para que estén lo más separados posible entre sí (ninguna pareja por
// debajo de ~12 en OKLab), dentro de la luminosidad y saturación recomendadas sobre negro.
export function categoriasPorDefecto(): Categoria[] {
  const lista: [string, string, Categoria['tipo'], string][] = [
    [CAT.supermercado, 'Supermercado', G, '#03ac80'],
    [CAT.comidaFuera, 'Comida fuera', G, '#ff4e1e'],
    [CAT.ocio, 'Ocio', G, '#bb5bf7'],
    [CAT.transporte, 'Transporte', G, '#1867dd'],
    [CAT.viajes, 'Viajes', G, '#1aa2d7'],
    [CAT.gasolina, 'Gasolina', G, '#cb8315'],
    [CAT.suscripciones, 'Suscripciones', G, '#e32668'],
    [CAT.ropa, 'Ropa', G, '#ed43c2'],
    [CAT.salud, 'Salud', G, '#a84811'],
    [CAT.deporte, 'Deporte', G, '#5b8301'],
    [CAT.hogar, 'Hogar', G, '#7978fb'],
    [CAT.educacion, 'Educación', G, '#7933e0'],
    [CAT.bizumEnviado, 'Bizum enviado', G, '#ab0fa5'],
    [CAT.transferenciasEnviadas, 'Transferencias enviadas', G, '#64748b'],
    [CAT.otrosGastos, 'Otros gastos', G, '#71717a'],
    [CAT.nomina, 'Nómina / trabajo', I, '#03ac80'],
    [CAT.bizumRecibido, 'Bizum recibido', I, '#1aa2d7'],
    [CAT.transferenciasRecibidas, 'Transferencias recibidas', I, '#1867dd'],
    [CAT.devoluciones, 'Devoluciones', I, '#cb8315'],
    [CAT.otrosIngresos, 'Otros ingresos', I, '#64748b'],
  ]
  return lista.map(([id, nombre, tipo, color], orden) => ({ id, nombre, tipo, color, orden }))
}

/** Categoría provisional por tipo y signo (la fase 4 añade las reglas por comercio). */
export function categoriaBasica(tipo: TipoMovimiento, importe: number): string {
  const entra = importe > 0
  switch (tipo) {
    case 'bizum':
      return entra ? CAT.bizumRecibido : CAT.bizumEnviado
    case 'transferencia':
      return entra ? CAT.transferenciasRecibidas : CAT.transferenciasEnviadas
    case 'devolucion':
      return CAT.devoluciones
    default:
      return entra ? CAT.otrosIngresos : CAT.otrosGastos
  }
}
