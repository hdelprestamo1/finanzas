import { useMemo, useState } from 'preact/hooks'
import type { ComponentChildren } from 'preact'
import { useApp } from '../estado/contexto'
import {
  ErrorImportacion,
  extractoBancario,
  preverImportacion,
  type PrevisionImportacion,
} from '../importador'
import { NOMBRE_TIPO, euros, eurosConSigno, fechaCorta } from '../utilidades/formato'
import { categoriasPropuestas, importarExtracto } from '../categorias/operaciones'
import { PreguntasEmparejado } from '../componentes/preguntas-emparejado'
import { RecordatorioCopia } from '../componentes/aviso-copia'
import { leerVcard } from '../personas/vcard'
import { importarContactos } from '../personas/operaciones'

type Paso =
  | { tipo: 'elegir' }
  | { tipo: 'leyendo'; nombre: string }
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'previa'; prevision: PrevisionImportacion; nombre: string }
  | { tipo: 'guardando' }
  | { tipo: 'hecho'; nuevos: number; duplicados: number }

const fuente = extractoBancario

/**
 * Importar extractos y contactos. Va al principio de Ajustes; `resto` (el resto de ajustes)
 * se oculta mientras hay una importación en curso para no distraer.
 */
export function Importar({ resto }: { resto?: ComponentChildren }) {
  const app = useApp()
  const [paso, setPaso] = useState<Paso>({ tipo: 'elegir' })

  async function alElegir(archivo: File) {
    setPaso({ tipo: 'leyendo', nombre: archivo.name })
    try {
      // El archivo se lee en memoria y se descarta: nunca se guarda (§5.2).
      const extracto = await fuente.leer(await archivo.arrayBuffer(), archivo.name)
      const prevision = preverImportacion(extracto, app.estado.movimientos)
      setPaso({ tipo: 'previa', prevision, nombre: archivo.name })
    } catch (err) {
      setPaso({
        tipo: 'error',
        mensaje:
          err instanceof ErrorImportacion
            ? err.message
            : 'No se ha podido leer el archivo. ¿Es el Excel de movimientos del banco?',
      })
    }
  }

  async function confirmar(prevision: PrevisionImportacion, nombre: string) {
    setPaso({ tipo: 'guardando' })
    try {
      await app.actualizar((estado) =>
        importarExtracto(estado, prevision, {
          importacionId: crypto.randomUUID(),
          nombreArchivo: nombre,
          fecha: new Date().toISOString(),
        }),
      )
      setPaso({ tipo: 'hecho', nuevos: prevision.nuevos, duplicados: prevision.duplicados })
    } catch {
      setPaso({ tipo: 'error', mensaje: 'No se han podido guardar los movimientos.' })
    }
  }

  switch (paso.tipo) {
    case 'elegir':
      return (
        <>
          <ElegirArchivo alElegir={alElegir} />
          <ImportarContactos />
          {resto}
        </>
      )
    case 'leyendo':
      return <p class="tarjeta vacia">Leyendo {paso.nombre}…</p>
    case 'guardando':
      return <p class="tarjeta vacia">Guardando…</p>
    case 'error':
      return (
        <>
          <section class="tarjeta">
            <h2>No se ha importado nada</h2>
            <p class="error">{paso.mensaje}</p>
          </section>
          <ElegirArchivo alElegir={alElegir} />
          {resto}
        </>
      )
    case 'hecho':
      return (
        <>
          <section class="tarjeta">
            <h2>Importación completada</h2>
            <p>
              {paso.nuevos} {paso.nuevos === 1 ? 'movimiento nuevo' : 'movimientos nuevos'}
              {paso.duplicados > 0 && ` · ${paso.duplicados} ya estaban importados`}.
            </p>
            <RecordatorioCopia />
            <div class="botones">
              <a class="boton" href="#/movimientos">
                Ver movimientos
              </a>
              <button type="button" class="boton" onClick={() => setPaso({ tipo: 'elegir' })}>
                Importar otro
              </button>
            </div>
          </section>
          {/* Paso 6 del flujo (§8.1): preguntas de emparejado de deudas. */}
          <PreguntasEmparejado />
          {resto}
        </>
      )
    case 'previa':
      return (
        <VistaPrevia
          prevision={paso.prevision}
          nombre={paso.nombre}
          alCancelar={() => setPaso({ tipo: 'elegir' })}
          alConfirmar={() => confirmar(paso.prevision, paso.nombre)}
        />
      )
  }
}

function ElegirArchivo({ alElegir }: { alElegir: (archivo: File) => void }) {
  return (
    <section class="tarjeta">
      <h2>Extracto del banco</h2>
      <p class="secundario">
        Descarga los movimientos en <strong>Excel</strong> desde la web de tu banco y elígelo
        aquí. Se reconocen el de Kutxabank (<code>movimientos_N.xls</code>) y el de columnas
        «Fecha contable, Fecha valor, Descripción, Importe, Saldo»
        (<code>Movimientos_dd_mm_aaaa.xlsx</code>). Mejor periodos de días completos. El
        archivo se lee en este dispositivo y no se guarda.
      </p>
      <label class="boton principal selector-archivo">
        Elegir archivo
        <input
          type="file"
          accept={fuente.extensiones}
          onChange={(e) => {
            const archivo = e.currentTarget.files?.[0]
            e.currentTarget.value = '' // permite elegir otra vez el mismo archivo
            if (archivo) alElegir(archivo)
          }}
        />
      </label>
    </section>
  )
}

function VistaPrevia(props: {
  prevision: PrevisionImportacion
  nombre: string
  alCancelar: () => void
  alConfirmar: () => void
}) {
  const { prevision } = props
  const { extracto } = prevision
  const noReconocidos = prevision.filas.filter((f) => !f.leido.reconocido).length
  const { estado } = useApp()
  const propuestas = useMemo(() => categoriasPropuestas(estado, prevision), [estado, prevision])
  const nombreCategoria = (movimientoId: string) => {
    const id = propuestas.get(movimientoId)
    return estado.categorias.find((c) => c.id === id)?.nombre ?? '—'
  }

  return (
    <>
      <section class="tarjeta">
        <h2>Vista previa</h2>
        <p class="secundario nombre-archivo">{props.nombre}</p>
        <dl class="datos">
          <dt>Periodo</dt>
          <dd>
            {fechaCorta(extracto.periodoDesde)} – {fechaCorta(extracto.periodoHasta)}
          </dd>
          <dt>Saldo inicial</dt>
          <dd>{euros(extracto.saldoInicial)}</dd>
          <dt>Saldo final</dt>
          <dd>{euros(extracto.saldoFinal)}</dd>
          <dt>Movimientos</dt>
          <dd>{prevision.filas.length}</dd>
          <dt>Nuevos</dt>
          <dd>
            <strong>{prevision.nuevos}</strong>
          </dd>
          <dt>Ya importados</dt>
          <dd>{prevision.duplicados}</dd>
        </dl>
        <p class="exito comprobacion">✓ El saldo cuadra en todas las filas</p>
        {prevision.avisoContinuidad && <div class="aviso">{prevision.avisoContinuidad}</div>}
        {noReconocidos > 0 && (
          <div class="aviso">
            {noReconocidos === 1 ? 'Hay 1 movimiento' : `Hay ${noReconocidos} movimientos`} de{' '}
            <strong>tipo no reconocido</strong>. Se importarán como «Otros». Avisa para añadir ese
            tipo a la app.
          </div>
        )}
        <div class="botones">
          <button type="button" class="boton" onClick={props.alCancelar}>
            Cancelar
          </button>
          <button
            type="button"
            class="boton principal"
            onClick={props.alConfirmar}
            disabled={prevision.nuevos === 0}
          >
            {prevision.nuevos === 0
              ? 'Nada nuevo que importar'
              : `Importar ${prevision.nuevos} ${prevision.nuevos === 1 ? 'movimiento' : 'movimientos'}`}
          </button>
        </div>
      </section>

      <section class="tarjeta lista-previa">
        <ul class="movimientos">
          {prevision.filas.map((f) => (
            <li key={f.id} class={f.duplicado ? 'duplicado' : undefined}>
              <div class="mov-texto">
                <span class="mov-concepto">{f.leido.concepto}</span>
                <span class="mov-detalle">
                  {fechaCorta(f.leido.fecha)} · {NOMBRE_TIPO[f.leido.tipo]} ·{' '}
                  {nombreCategoria(f.id)}
                  {!f.leido.reconocido && <span class="marca">tipo no reconocido</span>}
                  {f.duplicado && <span class="marca neutra">ya importado</span>}
                </span>
              </div>
              <span class={f.leido.importe > 0 ? 'mov-importe ingreso' : 'mov-importe'}>
                {eurosConSigno(f.leido.importe)}
              </span>
            </li>
          ))}
        </ul>
      </section>
    </>
  )
}

/** Contactos desde un archivo .vcf (§10.1): solo nombre y teléfonos. */
function ImportarContactos() {
  const app = useApp()
  const [resultado, setResultado] = useState<{ ok: boolean; texto: string } | null>(null)
  const [ayuda, setAyuda] = useState(false)

  return (
    <section class="tarjeta">
      <h2>Contactos</h2>
      <p class="secundario">
        Una app web no puede leer la agenda del iPhone: exporta tus contactos a un archivo{' '}
        <code>.vcf</code> y elígelo aquí. Solo se guardan el nombre y los teléfonos (cifrados).
        Reimportar no crea duplicados.
      </p>
      {ayuda ? (
        <ol class="ayuda-pasos">
          <li>
            <strong>En el iPhone:</strong> app Contactos → «Listas» (arriba a la izquierda) → mantén
            pulsada la lista → <em>Exportar</em> → guárdalo en Archivos.
          </li>
          <li>
            <strong>Desde el ordenador:</strong> icloud.com → Contactos → selecciona los contactos →
            menú de acciones → <em>Exportar vCard</em>.
          </li>
        </ol>
      ) : (
        <button type="button" class="enlace enlace-ayuda" onClick={() => setAyuda(true)}>
          ¿Cómo exporto mis contactos?
        </button>
      )}
      {resultado && <p class={resultado.ok ? 'exito' : 'error'}>{resultado.texto}</p>}
      <label class="boton selector-archivo">
        Elegir archivo .vcf
        <input
          type="file"
          accept=".vcf,text/vcard,text/x-vcard"
          onChange={async (e) => {
            const archivo = e.currentTarget.files?.[0]
            e.currentTarget.value = ''
            if (!archivo) return
            const contactos = leerVcard(await archivo.text())
            if (contactos.length === 0) {
              setResultado({ ok: false, texto: 'No se ha encontrado ningún contacto en ese archivo.' })
              return
            }
            let nuevos = 0
            let actualizados = 0
            await app.actualizar((est) => {
              const r = importarContactos(est, contactos)
              nuevos = r.nuevos
              actualizados = r.actualizados
              return r.estado
            })
            setResultado({
              ok: true,
              texto: `${contactos.length} contactos leídos: ${nuevos} nuevos, ${actualizados} con teléfonos añadidos.`,
            })
          }}
        />
      </label>
    </section>
  )
}
