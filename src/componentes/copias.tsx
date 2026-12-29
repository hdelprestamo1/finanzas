import { useState } from 'preact/hooks'
import { useApp, tipoDispositivo, type CopiaAbierta, type ResultadoFusion } from '../estado/contexto'
import { ContrasenaIncorrecta, CopiaNoValida, NecesitaContrasena } from '../seguridad/boveda'
import { soportaCarpeta, useSincronizacion } from '../copias/sincronizacion'
import { nombreCopiaFija } from '../copias/movil'
import { fechaCorta } from '../utilidades/formato'

export const DIAS_AVISO_COPIA = 30

const NOMBRE_DISPOSITIVO: Record<string, string> = { movil: 'móvil', iphone: 'móvil', ordenador: 'ordenador' }

/** Fecha y hora legibles de un ISO: "01/12/2026 10:30". */
export function fechaHora(iso: string): string {
  const d = new Date(iso)
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** ¿Hace falta recordar una copia? (nunca hecha o de hace más de 30 días) */
export function copiaPendiente(ultimaCopia: string | undefined, ahora = Date.now()): boolean {
  if (!ultimaCopia) return true
  return ahora - new Date(ultimaCopia).getTime() > DIAS_AVISO_COPIA * 86_400_000
}

/**
 * Entrega la copia: menú «Compartir» en el iPhone (→ Guardar en Archivos), descarga en el
 * ordenador. En el móvil se llama siempre igual, para reemplazar la anterior de la carpeta.
 * Devuelve false si se cierra el menú sin guardar (y entonces no cuenta como copia hecha).
 */
export function useGuardarCopia() {
  const app = useApp()
  return async (): Promise<boolean> => {
    const enMovil = tipoDispositivo() === 'movil'
    const { nombre, texto } = enMovil
      ? { nombre: nombreCopiaFija('movil'), texto: await app.copias.cifrar() }
      : await app.copias.exportar()
    const archivo = new File([texto], nombre, { type: 'application/octet-stream' })
    if (enMovil && navigator.canShare?.({ files: [archivo] })) {
      try {
        // Sin «title»: el iPhone lo guardaría como un «texto.txt» junto a la copia.
        await navigator.share({ files: [archivo] })
        await app.copias.marcarCopia(new Date().toISOString())
        return true
      } catch (e) {
        if ((e as Error).name === 'AbortError') return false // el usuario cerró el menú
      }
    }
    const url = URL.createObjectURL(archivo)
    const a = document.createElement('a')
    a.href = url
    a.download = nombre
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 10_000)
    if (enMovil) await app.copias.marcarCopia(new Date().toISOString())
    return true
  }
}

export function BotonGuardarCopia({ texto = 'Guardar copia', clase = 'boton' }: { texto?: string; clase?: string }) {
  const guardar = useGuardarCopia()
  const [ocupado, setOcupado] = useState(false)
  return (
    <button
      type="button"
      class={clase}
      disabled={ocupado}
      onClick={async () => {
        setOcupado(true)
        try {
          await guardar()
        } finally {
          setOcupado(false)
        }
      }}
    >
      {ocupado ? 'Cifrando…' : texto}
    </button>
  )
}

/** Sección de Ajustes (§11). */
export function CopiasYSincronizacion() {
  const { estado } = useApp()
  return (
    <section class="tarjeta">
      <h2>Copias y sincronización</h2>
      <p class="secundario">
        Las copias van <strong>cifradas con tu contraseña</strong>. Sirven para no perder los datos
        y para pasar los cambios entre el móvil y el ordenador: al cargarlas se{' '}
        <strong>fusionan</strong> con lo que ya tienes, sin duplicar.
      </p>
      {tipoDispositivo() === 'movil' && (
        <div class="sincronizacion">
          <h3>Sincronizar con el ordenador</h3>
          <SincronizarMovil />
        </div>
      )}
      <dl class="datos">
        <dt>Última copia</dt>
        <dd>{estado.ultimaCopia ? fechaHora(estado.ultimaCopia) : 'Nunca'}</dd>
      </dl>
      <div class="botones botones-copias">
        <CargarCopia />
        <BotonGuardarCopia clase={tipoDispositivo() === 'movil' ? 'boton' : 'boton principal'} />
      </div>
      {soportaCarpeta() && <CarpetaSincronizacion />}
      <AyudaSincronizacion />
    </section>
  )
}

function textoResultado(r: ResultadoFusion): string {
  const n = (x: number, uno: string, varios: string) => x && `${x} ${x === 1 ? uno : varios}`
  const partes = [
    n(r.movimientos, 'movimiento', 'movimientos'),
    n(r.deudas, 'deuda', 'deudas'),
    n(r.pagos, 'pago', 'pagos'),
    n(r.personas, 'persona', 'personas'),
  ].filter(Boolean)
  return partes.length ? `Añadidos: ${partes.join(', ')}. Los cambios más recientes se han aplicado.` : 'Ya estaba todo al día.'
}

type PasoMovil =
  | { tipo: 'traer'; error?: string }
  | { tipo: 'contrasena'; texto: string; error?: string }
  | { tipo: 'guardar'; mensaje: string; cancelado: boolean }
  | { tipo: 'hecho' }

/**
 * Sincronizar en el móvil, en una sola pasada: 1) traer (elegir el archivo del ordenador, que
 * se fusiona directamente) y 2) guardar el resultado en la misma carpeta. El iPhone exige un
 * toque para cada cosa. El ordenador recoge el archivo solo al abrir la app.
 */
export function SincronizarMovil() {
  const app = useApp()
  const s = useSincronizacion()
  const guardar = useGuardarCopia()
  const [paso, setPaso] = useState<PasoMovil>({ tipo: 'traer' })
  const [contrasena, setContrasena] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function traer(texto: string, clave?: string) {
    setOcupado(true)
    try {
      const copia = await app.copias.abrir(texto, clave)
      if (copia.archivo.dispositivo === 'movil') {
        setPaso({ tipo: 'traer', error: 'Ese archivo es del móvil. Elige finanzas-ordenador.finanzas.' })
        return
      }
      const r = await app.copias.fusionar(copia)
      setPaso({
        tipo: 'guardar',
        cancelado: false,
        mensaje: `Copia del ordenador del ${fechaHora(copia.archivo.creado)}. ${textoResultado(r)}`,
      })
    } catch (e) {
      if (e instanceof NecesitaContrasena) setPaso({ tipo: 'contrasena', texto })
      else if (e instanceof ContrasenaIncorrecta) setPaso({ tipo: 'contrasena', texto, error: 'Contraseña incorrecta' })
      else if (e instanceof CopiaNoValida) setPaso({ tipo: 'traer', error: 'Ese archivo no es una copia de Finanzas.' })
      else setPaso({ tipo: 'traer', error: 'No se ha podido leer la copia.' })
    } finally {
      setOcupado(false)
      setContrasena('')
    }
  }

  if (paso.tipo === 'contrasena') {
    return (
      <form
        class="formulario"
        onSubmit={(e) => {
          e.preventDefault()
          if (contrasena) void traer(paso.texto, contrasena)
        }}
      >
        <p>Escribe la contraseña del ordenador. Si es la misma que aquí, no se volverá a pedir.</p>
        <input
          type="password"
          value={contrasena}
          onInput={(e) => setContrasena(e.currentTarget.value)}
          aria-label="Contraseña de la copia"
          autocomplete="current-password"
        />
        {paso.error && <p class="error">{paso.error}</p>}
        <div class="botones">
          <button type="button" class="boton" onClick={() => setPaso({ tipo: 'traer' })}>
            Cancelar
          </button>
          <button type="submit" class="boton principal" disabled={!contrasena || ocupado}>
            {ocupado ? 'Comprobando…' : 'Abrir'}
          </button>
        </div>
      </form>
    )
  }

  if (paso.tipo === 'guardar') {
    return (
      <div class="sincronizar-movil" role="status">
        <p class="exito">{paso.mensaje}</p>
        <p class="secundario">
          Paso 2 de 2: guárdalo en la misma carpeta. Si pregunta, elige <strong>Reemplazar</strong>.
        </p>
        {paso.cancelado && <p class="error">No se ha guardado: el ordenador aún no verá tus cambios.</p>}
        <button
          type="button"
          class="boton principal"
          disabled={ocupado}
          onClick={async () => {
            setOcupado(true)
            try {
              if (await guardar()) {
                await s.marcarMovil(new Date().toISOString())
                setPaso({ tipo: 'hecho' })
              } else setPaso({ ...paso, cancelado: true })
            } finally {
              setOcupado(false)
            }
          }}
        >
          {ocupado ? 'Cifrando…' : 'Guardar en la carpeta'}
        </button>
      </div>
    )
  }

  if (paso.tipo === 'hecho') {
    return (
      <p class="exito" role="status">
        Sincronizado. El ordenador recogerá tus cambios cuando abras la app allí.
      </p>
    )
  }

  return (
    <div class="sincronizar-movil">
      <p class="secundario">
        Paso 1 de 2: elige <strong>finanzas-ordenador</strong> en la carpeta que compartes con el ordenador.
        {s.ultimaMovil && ` Última vez: ${fechaHora(s.ultimaMovil)}.`}
      </p>
      {paso.error && <p class="error">{paso.error}</p>}
      <label class="boton principal selector-archivo">
        {ocupado ? 'Fusionando…' : 'Sincronizar'}
        <input
          type="file"
          disabled={ocupado}
          onChange={async (e) => {
            const archivo = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (archivo) await traer(await archivo.text())
          }}
        />
      </label>
    </div>
  )
}

type PasoCarga =
  | { tipo: 'inicio' }
  | { tipo: 'contrasena'; texto: string; error?: string }
  | { tipo: 'elegir'; copia: CopiaAbierta; confirmarReemplazo: boolean }
  | { tipo: 'hecho'; mensaje: string; ok: boolean }

/** Cargar una copia (.finanzas): fusionar (recomendado) o reemplazar todo. */
function CargarCopia() {
  const app = useApp()
  const [paso, setPaso] = useState<PasoCarga>({ tipo: 'inicio' })
  const [contrasena, setContrasena] = useState('')
  const [ocupado, setOcupado] = useState(false)

  async function abrir(texto: string, clave?: string) {
    setOcupado(true)
    try {
      const copia = await app.copias.abrir(texto, clave)
      setPaso({ tipo: 'elegir', copia, confirmarReemplazo: false })
    } catch (e) {
      if (e instanceof NecesitaContrasena) setPaso({ tipo: 'contrasena', texto })
      else if (e instanceof ContrasenaIncorrecta) setPaso({ tipo: 'contrasena', texto, error: 'Contraseña incorrecta' })
      else if (e instanceof CopiaNoValida) setPaso({ tipo: 'hecho', ok: false, mensaje: 'Ese archivo no es una copia de Finanzas.' })
      else setPaso({ tipo: 'hecho', ok: false, mensaje: 'No se ha podido leer la copia.' })
    } finally {
      setOcupado(false)
      setContrasena('')
    }
  }

  const selector = (
    <label class="boton selector-archivo">
      Cargar copia
      {/* Sin «accept»: en el iPhone una extensión desconocida dejaría el archivo en gris. */}
      <input
        type="file"
        onChange={async (e) => {
          const archivo = e.currentTarget.files?.[0]
          e.currentTarget.value = ''
          if (archivo) await abrir(await archivo.text())
        }}
      />
    </label>
  )

  if (paso.tipo === 'inicio') return selector

  return (
    <div class="panel-copia">
      {paso.tipo === 'hecho' && (
        <>
          <p class={paso.ok ? 'exito' : 'error'}>{paso.mensaje}</p>
          <button type="button" class="enlace" onClick={() => setPaso({ tipo: 'inicio' })}>
            Cerrar
          </button>
        </>
      )}

      {paso.tipo === 'contrasena' && (
        <form
          class="formulario"
          onSubmit={(e) => {
            e.preventDefault()
            if (contrasena) void abrir(paso.texto, contrasena)
          }}
        >
          <p>
            Esta copia se hizo en otro dispositivo. Escribe la contraseña con la que se creó (si es la
            misma que la tuya, a partir de ahora ya no se pedirá).
          </p>
          <input
            type="password"
            value={contrasena}
            onInput={(e) => setContrasena(e.currentTarget.value)}
            aria-label="Contraseña de la copia"
            autocomplete="current-password"
            autofocus
          />
          {paso.error && <p class="error">{paso.error}</p>}
          <div class="botones">
            <button type="button" class="boton" onClick={() => setPaso({ tipo: 'inicio' })}>
              Cancelar
            </button>
            <button type="submit" class="boton principal" disabled={!contrasena || ocupado}>
              {ocupado ? 'Comprobando…' : 'Abrir'}
            </button>
          </div>
        </form>
      )}

      {paso.tipo === 'elegir' && (
        <div class="formulario">
          <p>
            Copia del <strong>{NOMBRE_DISPOSITIVO[paso.copia.archivo.dispositivo] ?? paso.copia.archivo.dispositivo}</strong>{' '}
            del {fechaHora(paso.copia.archivo.creado)}: {paso.copia.estado.movimientos.length} movimientos y{' '}
            {paso.copia.estado.personas.length} personas.
          </p>
          <div class="botones">
            <button
              type="button"
              class="boton principal"
              disabled={ocupado}
              onClick={async () => {
                setOcupado(true)
                try {
                  const r = await app.copias.fusionar(paso.copia)
                  setPaso({ tipo: 'hecho', ok: true, mensaje: textoResultado(r) })
                } finally {
                  setOcupado(false)
                }
              }}
            >
              Fusionar con mis datos
            </button>
          </div>
          {paso.confirmarReemplazo ? (
            <div class="aviso">
              <p>
                Se borrará <strong>todo</strong> lo de este dispositivo y quedará solo lo de la copia
                del {fechaCorta(paso.copia.archivo.creado.slice(0, 10))}. No se puede deshacer.
              </p>
              <div class="botones">
                <button
                  type="button"
                  class="boton"
                  onClick={() => setPaso({ ...paso, confirmarReemplazo: false })}
                >
                  Cancelar
                </button>
                <button
                  type="button"
                  class="boton peligro relleno"
                  onClick={async () => {
                    await app.copias.reemplazar(paso.copia)
                    setPaso({ tipo: 'hecho', ok: true, mensaje: 'Datos reemplazados por los de la copia.' })
                  }}
                >
                  Reemplazar todo
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              class="enlace peligro"
              onClick={() => setPaso({ ...paso, confirmarReemplazo: true })}
            >
              En vez de fusionar, reemplazar todo por la copia…
            </button>
          )}
          <button type="button" class="enlace" onClick={() => setPaso({ tipo: 'inicio' })}>
            Cancelar
          </button>
        </div>
      )}
    </div>
  )
}

/** Sincronización automática con una carpeta (solo en navegadores que lo permiten: Chrome/Edge). */
function CarpetaSincronizacion() {
  const s = useSincronizacion()
  const [contrasena, setContrasena] = useState('')
  const e = s.estado

  return (
    <div class="sincronizacion">
      <h3>Sincronización automática (este ordenador)</h3>
      {e.tipo === 'sin-carpeta' && (
        <>
          <p class="secundario">
            Elige una carpeta de <strong>iCloud Drive</strong> u <strong>OneDrive</strong>. La app
            guardará ahí su copia tras cada cambio y, al abrirla, traerá lo que hayas hecho en el móvil.
          </p>
          <button type="button" class="boton" onClick={() => void s.elegirCarpeta().catch(() => undefined)}>
            Elegir carpeta
          </button>
        </>
      )}
      {e.tipo !== 'sin-carpeta' && e.tipo !== 'no-disponible' && (
        <p class="estado-sincronizacion">
          <span class={`indicador ${e.tipo}`} aria-hidden="true" />
          <span>
            Carpeta <strong>{e.carpeta}</strong>
            {e.tipo === 'sincronizando' && ' · sincronizando…'}
            {e.tipo === 'al-dia' && ` · al día (${fechaHora(e.hora)})`}
            {e.tipo === 'sin-permiso' && ' · pendiente de permiso'}
            {e.tipo === 'error' && ` · ${e.mensaje}`}
          </span>
        </p>
      )}
      {e.tipo === 'al-dia' && e.resumen && (e.resumen.movimientos || e.resumen.deudas || e.resumen.pagos) ? (
        <p class="exito">{textoResultado(e.resumen)}</p>
      ) : null}
      {e.tipo === 'sin-permiso' && (
        <button type="button" class="boton principal" onClick={() => void s.reanudar()}>
          Permitir y sincronizar
        </button>
      )}
      {e.tipo === 'contrasena' && (
        <form
          class="formulario"
          onSubmit={(ev) => {
            ev.preventDefault()
            if (contrasena) void s.enviarContrasena(contrasena).then(() => setContrasena(''))
          }}
        >
          <p>
            La copia <code>{e.archivo}</code> se hizo en otro dispositivo con otra clave. Escribe tu
            contraseña una vez para unificarlas.
          </p>
          <input
            type="password"
            value={contrasena}
            onInput={(ev) => setContrasena(ev.currentTarget.value)}
            aria-label="Contraseña de la copia"
            autocomplete="current-password"
          />
          {e.error && <p class="error">{e.error}</p>}
          <button type="submit" class="boton principal" disabled={!contrasena}>
            Sincronizar
          </button>
        </form>
      )}
      {(e.tipo === 'al-dia' || e.tipo === 'error') && (
        <div class="botones">
          <button type="button" class="boton" onClick={() => void s.desvincular()}>
            Desvincular
          </button>
          <button type="button" class="boton" onClick={() => void s.sincronizarAhora()}>
            Sincronizar ahora
          </button>
        </div>
      )}
    </div>
  )
}

function AyudaSincronizacion() {
  return (
    <details class="ayuda-sincronizacion">
      <summary>¿Cómo sincronizo el móvil y el ordenador?</summary>
      <p>
        Usa una carpeta en la nube que veas desde los dos, por ejemplo <strong>iCloud Drive</strong>{' '}
        (en Windows, con la app «iCloud para Windows») u <strong>OneDrive</strong> (en el iPhone, con la
        app de OneDrive, que aparece dentro de Archivos). Crea en ella una carpeta llamada «Finanzas».
        La app nunca se conecta a internet: solo deja y lee archivos cifrados en esa carpeta.
      </p>
      <ol>
        <li>
          <strong>En el ordenador (una sola vez):</strong> aquí mismo, «Elegir carpeta» → la carpeta
          «Finanzas». Desde entonces se sincroniza solo al abrir la app y tras cada cambio.
        </li>
        <li>
          <strong>En el iPhone:</strong> «Sincronizar» → carpeta «Finanzas» →{' '}
          <code>finanzas-ordenador.finanzas</code>. Así traes lo del ordenador.
        </li>
        <li>
          Después, «Guardar en la carpeta» → «Guardar en Archivos» → la misma carpeta, reemplazando el
          archivo anterior si te lo pregunta. El ordenador lo recogerá solo la próxima vez que abras la
          app allí, y dejará en la carpeta únicamente la última copia del móvil.
        </li>
      </ol>
      <p>
        Usa la <strong>misma contraseña</strong> en los dos dispositivos. La primera vez que cargues
        una copia del otro, te la pedirá una vez para unificar las claves.
      </p>
      <p>
        Fusionar no duplica nada: los movimientos se reconocen aunque estén en los dos, y si un mismo
        dato cambió en los dos sitios, se queda el cambio más reciente.
      </p>
    </details>
  )
}
