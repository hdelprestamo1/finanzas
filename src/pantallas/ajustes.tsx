import { useEffect, useState } from 'preact/hooks'
import { Importar } from './importar'
import { useApp } from '../estado/contexto'
import { BorrarTodo } from '../componentes/borrar-todo'
import { Categorias, Reglas } from '../componentes/categorias-ajustes'
import { CopiasYSincronizacion } from '../componentes/copias'
import {
  ContrasenaIncorrecta,
  LONGITUD_MINIMA_CONTRASENA,
  activarBiometria,
  biometriaActivada,
  desactivarBiometria,
} from '../seguridad/boveda'
import { BiometriaNoSoportada, biometriaDisponible, nombreBiometria } from '../seguridad/biometria'
import { normalizar } from '../utilidades/texto'
import { actualizarAhora, buscarActualizacion, type ResultadoBusqueda } from '../actualizaciones'

const OPCIONES_BLOQUEO = [1, 2, 5, 10, 15, 30]

/** Pestaña Ajustes: arriba importar (extractos y contactos) y debajo las preferencias. */
export function Ajustes() {
  return <Importar resto={<Preferencias />} />
}

function Preferencias() {
  const app = useApp()

  return (
    <>
      <MiNombre />

      <CopiasYSincronizacion />

      <Categorias />

      <Reglas />

      <section class="tarjeta">
        <h2>Seguridad</h2>
        <label class="fila">
          <span>Bloquear tras</span>
          <select
            value={app.estado.ajustes.minutosBloqueo}
            onChange={(e) => {
              const minutos = Number(e.currentTarget.value)
              void app.actualizar((estado) => ({
                ...estado,
                ajustes: { ...estado.ajustes, minutosBloqueo: minutos },
              }))
            }}
          >
            {OPCIONES_BLOQUEO.map((m) => (
              <option key={m} value={m}>
                {m} {m === 1 ? 'minuto' : 'minutos'}
              </option>
            ))}
          </select>
        </label>
        <p class="secundario">
          Sin actividad, o en segundo plano, durante ese tiempo. Al bloquear se borran de la
          memoria la clave y los datos descifrados.
        </p>
        <button type="button" class="boton" onClick={app.bloquear}>
          Bloquear ahora
        </button>
        <DesbloqueoBiometrico />
      </section>

      <CambiarContrasena />

      <InfoAplicacion />

      <section class="tarjeta">
        <h2>Borrar datos</h2>
        <p class="secundario">Elimina todo lo guardado en este dispositivo.</p>
        <BorrarTodo alBorrar={app.borrarTodo} />
      </section>
    </>
  )
}

/** Nombres con los que aparece el usuario en los Bizum: se ignoran al emparejar (§7, §8.3). */
function MiNombre() {
  const app = useApp()
  const [nuevo, setNuevo] = useState('')
  const nombres = app.estado.ajustes.miNombre

  function guardar(lista: string[]) {
    void app.actualizar((estado) => ({ ...estado, ajustes: { ...estado.ajustes, miNombre: lista } }))
  }

  return (
    <section class="tarjeta">
      <h2>Mi nombre</h2>
      <p class="secundario">
        Cómo apareces tú en los textos de Bizum (por ejemplo, tu nombre de pila). Estos nombres
        nunca se confundirán con otra persona al emparejar deudas.
      </p>
      {nombres.length > 0 && (
        <ul class="etiquetas">
          {nombres.map((n) => (
            <li key={n}>
              {n}
              <button
                type="button"
                aria-label={`Quitar ${n}`}
                onClick={() => guardar(nombres.filter((x) => x !== n))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        class="fila-formulario"
        onSubmit={(e) => {
          e.preventDefault()
          const limpio = nuevo.trim().replace(/\s+/g, ' ')
          if (!limpio) return
          if (!nombres.some((n) => normalizar(n) === normalizar(limpio))) guardar([...nombres, limpio])
          setNuevo('')
        }}
      >
        <input
          type="text"
          value={nuevo}
          onInput={(e) => setNuevo(e.currentTarget.value)}
          placeholder="Añadir nombre"
          aria-label="Añadir nombre"
          autocomplete="off"
        />
        <button type="submit" class="boton" disabled={!nuevo.trim()}>
          Añadir
        </button>
      </form>
    </section>
  )
}

function CambiarContrasena() {
  const app = useApp()
  const [abierto, setAbierto] = useState(false)
  const [actual, setActual] = useState('')
  const [nueva, setNueva] = useState('')
  const [repetida, setRepetida] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [mensaje, setMensaje] = useState<{ tipo: 'ok' | 'error'; texto: string } | null>(null)

  const corta = [...nueva].length < LONGITUD_MINIMA_CONTRASENA
  const valido = actual !== '' && !corta && nueva === repetida

  function cerrar() {
    setAbierto(false)
    setActual('')
    setNueva('')
    setRepetida('')
  }

  return (
    <section class="tarjeta">
      <h2>Contraseña</h2>
      {mensaje && <p class={mensaje.tipo === 'ok' ? 'exito' : 'error'}>{mensaje.texto}</p>}
      {!abierto ? (
        <button
          type="button"
          class="boton"
          onClick={() => {
            setMensaje(null)
            setAbierto(true)
          }}
        >
          Cambiar contraseña
        </button>
      ) : (
        <form
          class="formulario"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!valido) return
            setOcupado(true)
            setMensaje(null)
            try {
              await app.cambiarContrasena(actual, nueva)
              cerrar()
              setMensaje({
                tipo: 'ok',
                texto:
                  'Contraseña cambiada. Las copias de seguridad antiguas siguen usando la contraseña anterior. Si usabas Face ID o Windows Hello, vuelve a activarlo.',
              })
            } catch (err) {
              setMensaje({
                tipo: 'error',
                texto:
                  err instanceof ContrasenaIncorrecta
                    ? 'La contraseña actual no es correcta'
                    : 'No se ha podido cambiar la contraseña',
              })
            } finally {
              setOcupado(false)
            }
          }}
        >
          <label>
            Contraseña actual
            <input
              type="password"
              value={actual}
              onInput={(e) => setActual(e.currentTarget.value)}
              autocomplete="current-password"
            />
          </label>
          <label>
            Contraseña nueva
            <input
              type="password"
              value={nueva}
              onInput={(e) => setNueva(e.currentTarget.value)}
              autocomplete="new-password"
            />
            {nueva !== '' && corta && (
              <span class="ayuda error">Mínimo {LONGITUD_MINIMA_CONTRASENA} caracteres</span>
            )}
          </label>
          <label>
            Repite la nueva
            <input
              type="password"
              value={repetida}
              onInput={(e) => setRepetida(e.currentTarget.value)}
              autocomplete="new-password"
            />
            {repetida !== '' && repetida !== nueva && <span class="ayuda error">No coinciden</span>}
          </label>
          <div class="botones">
            <button type="button" class="boton" onClick={cerrar} disabled={ocupado}>
              Cancelar
            </button>
            <button type="submit" class="boton principal" disabled={!valido || ocupado}>
              {ocupado ? 'Cambiando…' : 'Cambiar'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}

function InfoAplicacion() {
  const [persistente, setPersistente] = useState<boolean | null>(null)

  useEffect(() => {
    navigator.storage?.persisted?.().then(setPersistente, () => setPersistente(false))
  }, [])

  return (
    <section class="tarjeta">
      <h2>Aplicación</h2>
      <dl class="datos">
        <dt>Versión</dt>
        <dd>{__APP_VERSION__}</dd>
        <dt>Almacenamiento persistente</dt>
        <dd>{persistente === null ? '…' : persistente ? 'Concedido' : 'No concedido'}</dd>
      </dl>
      <BuscarActualizacion />
    </section>
  )
}

/** Desbloquear con Face ID / Windows Hello (passkey con PRF). */
function DesbloqueoBiometrico() {
  const [disponible, setDisponible] = useState<boolean | null>(null)
  const [activada, setActivada] = useState(false)
  const [pidiendo, setPidiendo] = useState(false)
  const [contrasena, setContrasena] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [mensaje, setMensaje] = useState<{ ok: boolean; texto: string } | null>(null)
  const nombre = nombreBiometria()

  useEffect(() => {
    void biometriaDisponible().then(setDisponible)
    void biometriaActivada().then(setActivada)
  }, [])

  if (disponible === null) return null
  if (!disponible) {
    return <p class="secundario biometria">Este dispositivo no tiene Face ID, Touch ID ni Windows Hello disponibles.</p>
  }

  return (
    <div class="biometria">
      <div class="fila">
        <span>Desbloquear con {nombre}</span>
        <span class={activada ? 'ingreso' : 'secundario'}>{activada ? 'Activado' : 'Desactivado'}</span>
      </div>
      {mensaje && <p class={mensaje.ok ? 'exito' : 'error'}>{mensaje.texto}</p>}
      {activada ? (
        <button
          type="button"
          class="boton"
          onClick={async () => {
            await desactivarBiometria()
            setActivada(false)
            setMensaje({ ok: true, texto: `${nombre} desactivado. Se pedirá la contraseña.` })
          }}
        >
          Desactivar
        </button>
      ) : pidiendo ? (
        <form
          class="formulario"
          onSubmit={async (e) => {
            e.preventDefault()
            if (!contrasena) return
            setOcupado(true)
            setMensaje(null)
            try {
              await activarBiometria(contrasena)
              setActivada(true)
              setPidiendo(false)
              setMensaje({ ok: true, texto: `Listo: la próxima vez podrás desbloquear con ${nombre}.` })
            } catch (err) {
              const nombreError = (err as Error).name
              setMensaje({
                ok: false,
                texto:
                  err instanceof ContrasenaIncorrecta
                    ? 'Contraseña incorrecta.'
                    : err instanceof BiometriaNoSoportada
                      ? `Este dispositivo no permite usar ${nombre} para cifrar los datos (en iPhone hace falta iOS 18 o posterior). Si se llegó a crear una clave de acceso «Finanzas», puedes borrarla en Ajustes → Contraseñas.`
                      : nombreError === 'NotAllowedError' || nombreError === 'AbortError'
                        ? 'Cancelado.'
                        : `No se ha podido activar ${nombre}.`,
              })
            } finally {
              setOcupado(false)
              setContrasena('')
            }
          }}
        >
          <p class="secundario">
            Escribe tu contraseña una vez. Si {nombre} falla, el sistema puede ofrecer el código del
            dispositivo: quien lo sepa podría abrir la app. La contraseña seguirá sirviendo siempre.
          </p>
          <input
            type="password"
            value={contrasena}
            onInput={(e) => setContrasena(e.currentTarget.value)}
            aria-label="Contraseña"
            autocomplete="current-password"
          />
          <div class="botones">
            <button type="button" class="boton" onClick={() => setPidiendo(false)} disabled={ocupado}>
              Cancelar
            </button>
            <button type="submit" class="boton principal" disabled={!contrasena || ocupado}>
              {ocupado ? 'Activando…' : `Activar ${nombre}`}
            </button>
          </div>
        </form>
      ) : (
        <button
          type="button"
          class="boton"
          onClick={() => {
            setMensaje(null)
            setPidiendo(true)
          }}
        >
          Activar {nombre}
        </button>
      )}
    </div>
  )
}

type EstadoActualizacion =
  | { tipo: 'inicio' }
  | { tipo: 'buscando' }
  | ResultadoBusqueda
  | { tipo: 'actualizando'; version: string }
  | { tipo: 'error'; version: string; mensaje: string }

/** «Buscar actualización» / «Actualizar ahora» (§6). Nunca se actualiza sola. */
function BuscarActualizacion() {
  const [estado, setEstado] = useState<EstadoActualizacion>({ tipo: 'inicio' })

  const buscar = async () => {
    setEstado({ tipo: 'buscando' })
    setEstado(await buscarActualizacion())
  }
  const actualizar = async (version: string) => {
    setEstado({ tipo: 'actualizando', version })
    try {
      await actualizarAhora() // recarga la página al terminar
    } catch (e) {
      setEstado({ tipo: 'error', version, mensaje: (e as Error).message })
    }
  }

  return (
    <div class="actualizacion">
      {estado.tipo === 'al-dia' && <p class="exito">Tienes la última versión.</p>}
      {estado.tipo === 'sin-conexion' && (
        <p class="error">No se ha podido comprobar. ¿Tienes conexión a internet?</p>
      )}
      {estado.tipo === 'nueva' && (
        <p>
          Hay una versión nueva: <strong>{estado.version}</strong>. Tus datos no cambian al
          actualizar.
        </p>
      )}
      {estado.tipo === 'actualizando' && <p class="secundario">Descargando la versión {estado.version}…</p>}
      {estado.tipo === 'error' && <p class="error">{estado.mensaje}. Inténtalo de nuevo.</p>}

      {estado.tipo === 'nueva' || estado.tipo === 'error' ? (
        <button type="button" class="boton principal" onClick={() => void actualizar(estado.version)}>
          Actualizar ahora
        </button>
      ) : (
        <button
          type="button"
          class="boton"
          disabled={estado.tipo === 'buscando' || estado.tipo === 'actualizando'}
          onClick={() => void buscar()}
        >
          {estado.tipo === 'buscando' ? 'Buscando…' : 'Buscar actualización'}
        </button>
      )}
    </div>
  )
}
