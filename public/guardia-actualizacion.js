// Guardia de actualizaciones (§6): una versión nueva de la app solo se instala si el
// usuario lo ha pedido con «Actualizar ahora» en los últimos minutos. Si el navegador
// descarga una versión nueva por su cuenta, su instalación falla y se sigue usando la
// actual (el navegador lo reintentará más tarde, con el mismo resultado).
//
// Se carga dentro del service worker (importScripts) y no tiene acceso a los datos.

const CACHE_CONTROL = 'finanzas-control'
const PERMISO = 'permitir-actualizacion' // marca de tiempo que pone la página al pulsar el botón
const GUARDIA = 'guardia-activa' // existe desde que hay una versión con guardia instalada
const VIGENCIA_MS = 10 * 60 * 1000

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      if (!self.registration.active) return // primera instalación: siempre
      const cache = await caches.open(CACHE_CONTROL)
      // Paso desde una versión sin guardia (≤ 0.7.x): se permite una única vez.
      if (!(await cache.match(GUARDIA))) return
      const permiso = await cache.match(PERMISO)
      const cuando = permiso ? Number(await permiso.text()) : 0
      if (!(Date.now() - cuando < VIGENCIA_MS)) {
        throw new Error('Actualización no solicitada por el usuario: se mantiene la versión actual')
      }
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHE_CONTROL)
      await cache.put(GUARDIA, new Response('1'))
      await cache.delete(PERMISO) // el permiso sirve para una sola actualización
    })(),
  )
})
