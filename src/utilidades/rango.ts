/** Rango de fechas inclusivo (aaaa-mm-dd). Un extremo vacío no limita; si vienen al revés, se ordenan. */
export function enRango(fecha: string, desde: string, hasta: string): boolean {
  const [a, b] = desde && hasta && desde > hasta ? [hasta, desde] : [desde, hasta]
  return (!a || fecha >= a) && (!b || fecha <= b)
}

/** Días naturales entre dos fechas, ambas incluidas (1 si son el mismo día). */
export function diasEntre(desde: string, hasta: string): number {
  const ms = Math.abs(Date.parse(`${hasta}T00:00:00Z`) - Date.parse(`${desde}T00:00:00Z`))
  return Math.round(ms / 86_400_000) + 1
}
