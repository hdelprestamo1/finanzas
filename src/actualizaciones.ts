// Actualizaciones solo bajo demanda (§6).
//
// - «Buscar actualización»: pide version.json al propio sitio (la única petición de red
//   que hace la app, y solo cuando el usuario pulsa el botón) y lo compara con la versión
//   que se está usando.
// - «Actualizar ahora»: da permiso a la guardia del service worker, le pide al navegador
//   que descargue la versión nueva, la activa en cuanto está lista y recarga la página.

export const VERSION_ACTUAL = __APP_VERSION__

/** Compara versiones "a.b.c": negativo si a < b, 0 si iguales, positivo si a > b. */
export function compararVersiones(a: string, b: string): number {
  const pa = a.split('.').map((n) => parseInt(n, 10) || 0)
  const pb = b.split('.').map((n) => parseInt(n, 10) || 0)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0)
    if (d !== 0) return d
  }
  return 0
}

export type ResultadoBusqueda =
  | { tipo: 'al-dia' }
  | { tipo: 'nueva'; version: string }
  | { tipo: 'sin-conexion' }

export async function buscarActualizacion(): Promise<ResultadoBusqueda> {
  try {
    const respuesta = await fetch(`${import.meta.env.BASE_URL}version.json?t=${Date.now()}`, {
      cache: 'no-store',
    })
    if (!respuesta.ok) return { tipo: 'sin-conexion' }
    const { version } = (await respuesta.json()) as { version?: string }
    if (typeof version !== 'string') return { tipo: 'sin-conexion' }
    return compararVersiones(version, VERSION_ACTUAL) > 0 ? { tipo: 'nueva', version } : { tipo: 'al-dia' }
  } catch {
    return { tipo: 'sin-conexion' }
  }
}

const CACHE_CONTROL = 'finanzas-control'
const PERMISO = 'permitir-actualizacion'
const ESPERA_MAXIMA_MS = 90_000

/** Descarga, activa la versión nueva y recarga. Si algo falla, lanza un error. */
export async function actualizarAhora(): Promise<void> {
  if (!('serviceWorker' in navigator)) {
    location.reload()
    return
  }
  const registro = await navigator.serviceWorker.getRegistration()
  if (!registro) {
    location.reload()
    return
  }

  // Permiso para la guardia del service worker (dura unos minutos y sirve una sola vez).
  const cache = await caches.open(CACHE_CONTROL)
  await cache.put(PERMISO, new Response(String(Date.now())))

  // Recargar en cuanto la versión nueva tome el control.
  const recargar = new Promise<void>((ok) => {
    navigator.serviceWorker.addEventListener('controllerchange', () => ok(), { once: true })
  })

  const nuevo = registro.waiting ?? (await esperarInstalacion(registro))
  nuevo.postMessage({ type: 'SKIP_WAITING' })
  await Promise.race([recargar, esperar(10_000)])
  location.reload()
}

/** Pide al navegador que descargue la versión nueva y espera a que quede lista. */
function esperarInstalacion(registro: ServiceWorkerRegistration): Promise<ServiceWorker> {
  return new Promise((ok, mal) => {
    const limite = setTimeout(() => mal(new Error('La descarga ha tardado demasiado')), ESPERA_MAXIMA_MS)
    const vigilar = (sw: ServiceWorker | null) => {
      if (!sw) return
      sw.addEventListener('statechange', () => {
        if (sw.state === 'installed') {
          clearTimeout(limite)
          ok(sw)
        } else if (sw.state === 'redundant') {
          clearTimeout(limite)
          mal(new Error('No se ha podido instalar la versión nueva'))
        }
      })
    }
    registro.addEventListener('updatefound', () => vigilar(registro.installing), { once: true })
    registro.update().catch((e: unknown) => {
      clearTimeout(limite)
      mal(e instanceof Error ? e : new Error('Sin conexión'))
    })
  })
}

const esperar = (ms: number) => new Promise((ok) => setTimeout(ok, ms))
