import { useCallback, useEffect, useMemo, useRef, useState } from 'preact/hooks'
import type { ComponentType } from 'preact'
import { Inicio } from './pantallas/inicio'
import { Movimientos } from './pantallas/movimientos'
import { Deudas } from './pantallas/deudas'
import { Ajustes } from './pantallas/ajustes'
import { Acceso } from './pantallas/acceso'
import { Icono, type NombreIcono } from './componentes/iconos'
import { Contexto, tipoDispositivo, useApp, type ContextoApp } from './estado/contexto'
import { diferencias, fusionarEstados, sellar } from './copias/fusion'
import { ProveedorSincronizacion } from './copias/sincronizacion'
import type { EstadoApp } from './estado/tipos'
import * as boveda from './seguridad/boveda'
import { actualizarDatos } from './estado/migraciones'
import { useBloqueoAutomatico } from './seguridad/bloqueo-automatico'
import { marcarApertura } from './componentes/cifra-animada'

interface Pestana {
  id: string
  titulo: string
  icono: NombreIcono
  Pantalla: ComponentType
}

const PESTANAS: Pestana[] = [
  { id: 'inicio', titulo: 'Inicio', icono: 'inicio', Pantalla: Inicio },
  { id: 'movimientos', titulo: 'Movimientos', icono: 'movimientos', Pantalla: Movimientos },
  { id: 'deudas', titulo: 'Deudas', icono: 'deudas', Pantalla: Deudas },
  { id: 'ajustes', titulo: 'Ajustes', icono: 'ajustes', Pantalla: Ajustes },
]

type Fase =
  | { tipo: 'cargando' }
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'crear' }
  | { tipo: 'desbloquear' }
  | { tipo: 'abierta'; estado: EstadoApp; cambios: number }

export function App() {
  const [fase, setFase] = useState<Fase>({ tipo: 'cargando' })
  // La sesión (con la clave) y el estado descifrado solo viven en memoria.
  const sesion = useRef<boveda.Sesion | null>(null)
  const estado = useRef<EstadoApp | null>(null)

  useEffect(() => {
    boveda.existeBoveda().then(
      (existe) => setFase({ tipo: existe ? 'desbloquear' : 'crear' }),
      () =>
        setFase({
          tipo: 'error',
          mensaje:
            'No se puede acceder al almacenamiento del navegador. Si estás en modo privado, abre la app en una ventana normal.',
        }),
    )
  }, [])

  const abrir = useCallback((nuevaSesion: boveda.Sesion, leido: EstadoApp) => {
    // Puesta al día de datos de versiones anteriores: categorías nuevas, orden por la
    // cadena de saldos y reglas por defecto actualizadas. Solo se guarda si cambia algo.
    const { estado: nuevoEstado, cambiado: cambia } = actualizarDatos(leido)
    sesion.current = nuevaSesion
    estado.current = nuevoEstado
    setFase({ tipo: 'abierta', estado: nuevoEstado, cambios: 0 })
    if (cambia) void boveda.guardarEstado(nuevaSesion, nuevoEstado)
  }, [])

  // Al bloquear se sueltan las referencias a la clave y a los datos descifrados.
  const bloquear = useCallback(() => {
    sesion.current = null
    estado.current = null
    setFase({ tipo: 'desbloquear' })
  }, [])

  const contexto = useMemo<ContextoApp | null>(() => {
    if (fase.tipo !== 'abierta') return null

    const guardar = async (nuevo: EstadoApp, esCambioDelUsuario: boolean) => {
      if (!sesion.current) throw new Error('La app está bloqueada')
      estado.current = nuevo
      setFase((f) =>
        f.tipo === 'abierta'
          ? { tipo: 'abierta', estado: nuevo, cambios: f.cambios + (esCambioDelUsuario ? 1 : 0) }
          : f,
      )
      await boveda.guardarEstado(sesion.current, nuevo)
    }
    const actual = () => {
      if (!sesion.current || !estado.current) throw new Error('La app está bloqueada')
      return { sesion: sesion.current, estado: estado.current }
    }

    return {
      estado: fase.estado,
      cambios: fase.cambios,
      async actualizar(cambio) {
        const { estado: anterior } = actual()
        // Sello con la hora: permite fusionar con otro dispositivo (gana lo más reciente).
        await guardar(sellar(anterior, cambio(anterior), new Date().toISOString()), true)
      },
      copias: {
        async exportar() {
          const { sesion: s, estado: e } = actual()
          const ahora = new Date()
          const conFecha = { ...e, ultimaCopia: ahora.toISOString() }
          const texto = await boveda.cifrarCopia(s, conFecha, tipoDispositivo(), ahora.toISOString())
          await guardar(conFecha, false)
          const p = (n: number) => String(n).padStart(2, '0')
          const sello = `${ahora.getFullYear()}-${p(ahora.getMonth() + 1)}-${p(ahora.getDate())}-${p(ahora.getHours())}${p(ahora.getMinutes())}`
          return { nombre: `finanzas-${tipoDispositivo()}-${sello}.finanzas`, texto }
        },
        async cifrar() {
          const { sesion: s, estado: e } = actual()
          return boveda.cifrarCopia(s, e, tipoDispositivo(), new Date().toISOString())
        },
        async abrir(texto, contrasena) {
          const { sesion: s, estado: e } = actual()
          const archivo = boveda.leerCopia(texto)
          const remoto = await boveda.abrirCopia(archivo, s, contrasena)
          // Con la contraseña correcta, este dispositivo pasa a usar la misma clave que la
          // copia: las siguientes sincronizaciones ya no la pedirán.
          if (contrasena !== undefined && !boveda.mismaClave(archivo, s)) {
            sesion.current = await boveda.adoptarClaveDeCopia(archivo, contrasena, e)
          }
          return { archivo, estado: actualizarDatos(remoto).estado }
        },
        async fusionar(copia) {
          const { estado: e } = actual()
          const fusionado = fusionarEstados(e, copia.estado)
          await guardar(fusionado, false)
          return diferencias(e, fusionado)
        },
        async reemplazar(copia) {
          await guardar(copia.estado, false)
        },
        async marcarCopia(fecha) {
          const { estado: e } = actual()
          await guardar({ ...e, ultimaCopia: fecha }, false)
        },
      },
      bloquear,
      async cambiarContrasena(actual, nueva) {
        if (!estado.current) throw new Error('La app está bloqueada')
        sesion.current = await boveda.cambiarContrasena(actual, nueva, estado.current)
      },
      async borrarTodo() {
        await boveda.borrarTodo()
        sesion.current = null
        estado.current = null
        setFase({ tipo: 'crear' })
      },
    }
  }, [fase, bloquear])

  switch (fase.tipo) {
    case 'cargando':
      return null
    case 'error':
      return (
        <div class="acceso">
          <p class="error">{fase.mensaje}</p>
        </div>
      )
    case 'crear':
    case 'desbloquear':
      return (
        <Acceso
          modo={fase.tipo}
          alAbrir={abrir}
          alBorrarTodo={async () => {
            await boveda.borrarTodo()
            setFase({ tipo: 'crear' })
          }}
        />
      )
    case 'abierta':
      return (
        <Contexto.Provider value={contexto}>
          <ProveedorSincronizacion>
            <Principal />
          </ProveedorSincronizacion>
        </Contexto.Provider>
      )
  }
}

function pestanaDesdeHash(): string {
  // «Importar» vive ahora dentro de Ajustes y las gráficas en Inicio; los enlaces antiguos siguen funcionando.
  const id = location.hash
    .replace(/^#\/?/, '')
    .replace(/^importar$/, 'ajustes')
    .replace(/^graficas$/, 'inicio')
  return PESTANAS.some((p) => p.id === id) ? id : 'inicio'
}

function Principal() {
  // Recién abierta o desbloqueada: Inicio entra con la animación de las cifras.
  useState(marcarApertura)
  const [activa, setActiva] = useState(pestanaDesdeHash)
  const contexto = useApp()
  useBloqueoAutomatico(contexto.estado.ajustes.minutosBloqueo, contexto.bloquear)

  useEffect(() => {
    const alCambiar = () => setActiva(pestanaDesdeHash())
    window.addEventListener('hashchange', alCambiar)
    return () => window.removeEventListener('hashchange', alCambiar)
  }, [])

  const actual = PESTANAS.find((p) => p.id === activa)!
  const { Pantalla } = actual

  return (
    <div class="app">
      <header class="cabecera">
        <h1>{actual.titulo}</h1>
        <button
          type="button"
          class="boton-icono"
          onClick={contexto.bloquear}
          aria-label="Bloquear"
          title="Bloquear"
        >
          <Icono nombre="candado" />
        </button>
      </header>
      <main class="contenido">
        <Pantalla />
      </main>
      <nav
        class="pestanas"
        aria-label="Secciones"
        style={{ '--activa': PESTANAS.findIndex((p) => p.id === activa), '--total': PESTANAS.length }}
      >
        {PESTANAS.map((p) => (
          <a
            key={p.id}
            href={`#/${p.id}`}
            class={p.id === activa ? 'pestana activa' : 'pestana'}
            aria-current={p.id === activa ? 'page' : undefined}
          >
            <Icono nombre={p.icono} />
            <span>{p.titulo}</span>
          </a>
        ))}
      </nav>
    </div>
  )
}
