// Sincronización entre dispositivos mediante una carpeta en la nube (iCloud Drive u
// OneDrive) que el propio sistema mantiene al día. La app NO se conecta a internet:
// solo lee y escribe archivos cifrados en esa carpeta.
//
// - En el ordenador (Chrome/Edge): se elige la carpeta una vez. Al abrir la app y al
//   volver a ella se leen todas las copias .finanzas de la carpeta y se fusionan; tras
//   cada cambio se escribe la copia de este dispositivo («finanzas-ordenador.finanzas»).
// - En el iPhone (Safari no permite acceder a carpetas): «Sincronizar» = elegir el
//   archivo del ordenador (se fusiona) y guardar después el resultado en la carpeta,
//   siempre como «finanzas-movil.finanzas» (ver SincronizarMovil en componentes/copias.tsx).

import { createContext, type ComponentChildren } from 'preact'
import { useCallback, useContext, useEffect, useRef, useState } from 'preact/hooks'
import { useApp, tipoDispositivo, type ResultadoFusion } from '../estado/contexto'
import {
  ContrasenaIncorrecta,
  NecesitaContrasena,
  guardarCarpeta,
  guardarUltimaSincronizacion,
  leerCarpeta,
  leerUltimaSincronizacion,
} from '../seguridad/boveda'
import { copiasSobrantes, nombreCopiaFija, type CopiaFusionada } from './movil'

// --- API de acceso a archivos (Chrome/Edge). TypeScript aún no la trae completa. ------

interface Permisos {
  queryPermission(o: { mode: 'readwrite' }): Promise<PermissionState>
  requestPermission(o: { mode: 'readwrite' }): Promise<PermissionState>
}
type Carpeta = FileSystemDirectoryHandle & Permisos & {
  values(): AsyncIterable<FileSystemHandle & { kind: 'file' | 'directory'; getFile?: () => Promise<File> }>
}

export const soportaCarpeta = (): boolean => typeof window !== 'undefined' && 'showDirectoryPicker' in window

const ESPERA_ESCRITURA_MS = 2500
const nombrePropio = () => nombreCopiaFija(tipoDispositivo())

async function tienePermiso(c: Carpeta, pedir: boolean): Promise<boolean> {
  if ((await c.queryPermission({ mode: 'readwrite' })) === 'granted') return true
  if (!pedir) return false
  return (await c.requestPermission({ mode: 'readwrite' })) === 'granted'
}

interface CopiaLeida {
  nombre: string
  texto: string
  modificada: number
}

async function leerCopiasDeCarpeta(c: Carpeta): Promise<CopiaLeida[]> {
  const copias: CopiaLeida[] = []
  for await (const h of c.values()) {
    if (h.kind !== 'file' || !h.name.toLowerCase().endsWith('.finanzas')) continue
    const archivo = await (h as FileSystemFileHandle).getFile()
    copias.push({ nombre: h.name, texto: await archivo.text(), modificada: archivo.lastModified })
  }
  return copias
}

async function escribirEnCarpeta(c: Carpeta, nombre: string, texto: string): Promise<void> {
  const archivo = await c.getFileHandle(nombre, { create: true })
  const escritura = await archivo.createWritable()
  await escritura.write(texto)
  await escritura.close()
}

/** Quita de la carpeta las copias antiguas del móvil. Si alguna no se puede, se deja para otra vez. */
async function limpiarCarpeta(c: Carpeta, fusionadas: (CopiaFusionada & { modificada: number })[]): Promise<void> {
  for (const nombre of copiasSobrantes(fusionadas)) {
    try {
      // Si ha cambiado desde que se leyó, su contenido nuevo aún no está fusionado: no se toca.
      const archivo = await (await c.getFileHandle(nombre)).getFile()
      if (archivo.lastModified !== fusionadas.find((f) => f.nombre === nombre)!.modificada) continue
      await c.removeEntry(nombre)
    } catch {
      /* bloqueada por OneDrive o ya borrada */
    }
  }
}

// --- Estado compartido con las pantallas ----------------------------------------------------

export type EstadoSincronizacion =
  | { tipo: 'no-disponible' } // navegador sin acceso a carpetas (iPhone)
  | { tipo: 'sin-carpeta' }
  | { tipo: 'sin-permiso'; carpeta: string }
  | { tipo: 'sincronizando'; carpeta: string }
  | { tipo: 'al-dia'; carpeta: string; hora: string; resumen: ResultadoFusion | null }
  | { tipo: 'contrasena'; carpeta: string; archivo: string; error?: string }
  | { tipo: 'error'; carpeta: string; mensaje: string }

interface ApiSincronizacion {
  estado: EstadoSincronizacion
  elegirCarpeta(): Promise<void>
  desvincular(): Promise<void>
  reanudar(): Promise<void>
  sincronizarAhora(): Promise<void>
  enviarContrasena(contrasena: string): Promise<void>
  /** Móvil: última vez que se completó «Sincronizar» en este dispositivo. */
  ultimaMovil: string | null
  marcarMovil(fecha: string): Promise<void>
}

const ContextoSincronizacion = createContext<ApiSincronizacion | null>(null)

export function useSincronizacion(): ApiSincronizacion {
  const c = useContext(ContextoSincronizacion)
  if (!c) throw new Error('useSincronizacion() fuera del proveedor')
  return c
}

const sumar = (a: ResultadoFusion, b: ResultadoFusion): ResultadoFusion => ({
  movimientos: a.movimientos + b.movimientos,
  deudas: a.deudas + b.deudas,
  pagos: a.pagos + b.pagos,
  personas: a.personas + b.personas,
})

export function ProveedorSincronizacion({ children }: { children: ComponentChildren }) {
  const app = useApp()
  const appRef = useRef(app)
  appRef.current = app
  const carpeta = useRef<Carpeta | null>(null)
  const [estado, setEstado] = useState<EstadoSincronizacion>(() =>
    soportaCarpeta() ? { tipo: 'sin-carpeta' } : { tipo: 'no-disponible' },
  )
  const ocupado = useRef(false)
  const [ultimaMovil, setUltimaMovil] = useState<string | null>(null)
  useEffect(() => {
    leerUltimaSincronizacion().then(setUltimaMovil, () => undefined)
  }, [])

  /** Lee y fusiona todas las copias de la carpeta y escribe la de este dispositivo. */
  const sincronizar = useCallback(async (contrasena?: string) => {
    const c = carpeta.current
    if (!c || ocupado.current) return
    ocupado.current = true
    setEstado({ tipo: 'sincronizando', carpeta: c.name })
    try {
      let resumen: ResultadoFusion = { movimientos: 0, deudas: 0, pagos: 0, personas: 0 }
      const fusionadas: (CopiaFusionada & { modificada: number })[] = []
      for (const { nombre, texto, modificada } of await leerCopiasDeCarpeta(c)) {
        if (nombre === nombrePropio()) continue // la propia ya está fusionada (es nuestra)
        let copia
        try {
          copia = await appRef.current.copias.abrir(texto, contrasena)
        } catch (e) {
          if (e instanceof NecesitaContrasena || e instanceof ContrasenaIncorrecta) {
            setEstado({
              tipo: 'contrasena',
              carpeta: c.name,
              archivo: nombre,
              ...(e instanceof ContrasenaIncorrecta ? { error: 'Contraseña incorrecta' } : {}),
            })
            return
          }
          continue // archivo dañado o que no es una copia: se ignora
        }
        resumen = sumar(resumen, await appRef.current.copias.fusionar(copia))
        fusionadas.push({ nombre, modificada, dispositivo: copia.archivo.dispositivo, creado: copia.archivo.creado })
      }
      const hora = new Date().toISOString()
      await escribirEnCarpeta(c, nombrePropio(), await appRef.current.copias.cifrar())
      await appRef.current.copias.marcarCopia(hora)
      // Lo último: aquí lo fusionado ya está guardado en este ordenador y en su copia.
      await limpiarCarpeta(c, fusionadas)
      setEstado({ tipo: 'al-dia', carpeta: c.name, hora, resumen })
    } catch {
      setEstado({
        tipo: 'error',
        carpeta: c.name,
        mensaje: 'No se ha podido leer o escribir en la carpeta. ¿Sigue existiendo?',
      })
    } finally {
      ocupado.current = false
    }
  }, [])

  // Al abrir la app: recuperar la carpeta elegida y sincronizar si hay permiso.
  useEffect(() => {
    if (!soportaCarpeta()) return
    void (async () => {
      const c = await leerCarpeta<Carpeta>()
      if (!c) return
      carpeta.current = c
      if (await tienePermiso(c, false)) await sincronizar()
      else setEstado({ tipo: 'sin-permiso', carpeta: c.name })
    })()
  }, [sincronizar])

  // Al volver a la app (p. ej. tras usar el móvil), traer los cambios.
  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === 'visible' && carpeta.current) void sincronizar()
    }
    document.addEventListener('visibilitychange', alVolver)
    return () => document.removeEventListener('visibilitychange', alVolver)
  }, [sincronizar])

  // Tras cada cambio del usuario, guardar la copia de este dispositivo (agrupando cambios seguidos).
  useEffect(() => {
    if (app.cambios === 0 || !carpeta.current) return
    const t = setTimeout(() => {
      const c = carpeta.current
      if (!c || ocupado.current) return
      void (async () => {
        try {
          if (!(await tienePermiso(c, false))) return
          await escribirEnCarpeta(c, nombrePropio(), await appRef.current.copias.cifrar())
          const hora = new Date().toISOString()
          await appRef.current.copias.marcarCopia(hora)
          setEstado((e) => (e.tipo === 'al-dia' ? { ...e, hora } : e))
        } catch {
          /* se reintentará en el próximo cambio o al volver a la app */
        }
      })()
    }, ESPERA_ESCRITURA_MS)
    return () => clearTimeout(t)
  }, [app.cambios])

  const api: ApiSincronizacion = {
    estado,
    async elegirCarpeta() {
      const c = (await (window as unknown as { showDirectoryPicker(o: object): Promise<Carpeta> }).showDirectoryPicker({
        id: 'finanzas-sincronizacion',
        mode: 'readwrite',
        startIn: 'documents',
      })) as Carpeta
      carpeta.current = c
      await guardarCarpeta(c)
      await sincronizar()
    },
    async desvincular() {
      carpeta.current = null
      await guardarCarpeta(null)
      setEstado({ tipo: 'sin-carpeta' })
    },
    async reanudar() {
      const c = carpeta.current
      if (c && (await tienePermiso(c, true))) await sincronizar()
    },
    sincronizarAhora: () => sincronizar(),
    enviarContrasena: (contrasena) => sincronizar(contrasena),
    ultimaMovil,
    async marcarMovil(fecha) {
      await guardarUltimaSincronizacion(fecha)
      setUltimaMovil(fecha)
    },
  }

  return <ContextoSincronizacion.Provider value={api}>{children}</ContextoSincronizacion.Provider>
}
