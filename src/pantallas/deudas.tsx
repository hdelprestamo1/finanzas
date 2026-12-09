import { useMemo, useState } from 'preact/hooks'
import { useApp } from '../estado/contexto'
import type { Deuda, Persona } from '../estado/tipos'
import { desglosePersona, historialPersona, personasConSaldo, saldoPersona } from '../deudas/saldos'
import { bizumEnviadosSinAsignar, DIAS_BIZUM_SIN_ASIGNAR } from '../deudas/emparejado'
import {
  crearDeuda,
  crearDeudasGrupo,
  descartarMovimiento,
  eliminarDeuda,
  eliminarPago,
  marcarSaldada,
  repartirImporte,
} from '../deudas/operaciones'
import { agregarAlias, quitarAlias, renombrarPersona } from '../personas/operaciones'
import { AsignarPersona, AvatarPersona, SelectorPersona } from '../componentes/personas'
import { TarjetaGrupo, TarjetaPregunta, usePreguntas } from '../componentes/preguntas-emparejado'
import { euros, eurosConSigno, fechaCorta } from '../utilidades/formato'
import { hoyISO, leerImporteUsuario } from '../utilidades/importe'

type Vista = { tipo: 'lista' } | { tipo: 'persona'; id: string } | { tipo: 'nueva'; personaId?: string }

export function Deudas() {
  const [vista, setVista] = useState<Vista>({ tipo: 'lista' })
  const irA = (v: Vista) => {
    setVista(v)
    window.scrollTo(0, 0)
  }

  if (vista.tipo === 'persona') {
    return (
      <FichaPersona
        id={vista.id}
        alVolver={() => irA({ tipo: 'lista' })}
        alNuevaDeuda={() => irA({ tipo: 'nueva', personaId: vista.id })}
      />
    )
  }
  if (vista.tipo === 'nueva') {
    return (
      <NuevaDeuda
        personaId={vista.personaId}
        alCancelar={() => irA(vista.personaId ? { tipo: 'persona', id: vista.personaId } : { tipo: 'lista' })}
        alGuardar={(personaId) => irA(personaId ? { tipo: 'persona', id: personaId } : { tipo: 'lista' })}
      />
    )
  }
  return (
    <ListaDeudas
      alAbrir={(id) => irA({ tipo: 'persona', id })}
      alNuevaDeuda={() => irA({ tipo: 'nueva' })}
    />
  )
}

/** "Te debe 40,00 €" / "Le debes 10,00 €" / "Al día" */
export function TextoSaldo({ saldo }: { saldo: number }) {
  if (saldo > 0) return <span class="ingreso">Te debe {euros(saldo)}</span>
  if (saldo < 0) return <span class="gasto">Le debes {euros(-saldo)}</span>
  return <span class="secundario">Al día</span>
}

// --- Lista principal --------------------------------------------------------------------

function ListaDeudas(props: { alAbrir: (id: string) => void; alNuevaDeuda: () => void }) {
  const { estado } = useApp()
  const conSaldo = useMemo(() => personasConSaldo(estado), [estado])
  const teDeben = conSaldo.filter((x) => x.saldo > 0).reduce((s, x) => s + x.saldo, 0)
  const debes = conSaldo.filter((x) => x.saldo < 0).reduce((s, x) => s - x.saldo, 0)

  return (
    <>
      <section class="cifras cifras-2">
        <div class="cifra">
          <span class="cifra-etiqueta">Te deben</span>
          <span class="cifra-valor ingreso">{euros(teDeben)}</span>
        </div>
        <div class="cifra">
          <span class="cifra-etiqueta">Debes</span>
          <span class="cifra-valor gasto">{euros(debes)}</span>
        </div>
      </section>

      <button type="button" class="boton principal boton-ancho" onClick={props.alNuevaDeuda}>
        Nueva deuda
      </button>

      <Coincidencias />

      <section class="tarjeta">
        <h2>Pendientes</h2>
        {conSaldo.length === 0 ? (
          <p class="secundario">Nadie te debe nada y no debes nada a nadie.</p>
        ) : (
          <ul class="lista-personas">
            {conSaldo.map(({ persona, saldo }) => (
              <li key={persona.id}>
                <button type="button" class="fila-persona" onClick={() => props.alAbrir(persona.id)}>
                  <AvatarPersona nombre={persona.nombre} />
                  <span class="nombre">{persona.nombre}</span>
                  <TextoSaldo saldo={saldo} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <BizumSinAsignar />

      <section class="tarjeta">
        <h2>Todas las personas</h2>
        <p class="secundario">
          {estado.personas.length} en total. Importa tus contactos en <a href="#/ajustes">Ajustes</a>.
        </p>
        <SelectorPersona alElegir={(p) => props.alAbrir(p.id)} />
      </section>
    </>
  )
}

/**
 * Botón «Asignar coincidencias»: abre la lista de Bizum que se parecen a alguna deuda
 * (concepto, importe, fecha, nombre). Nada se asigna sin pulsar.
 */
function Coincidencias() {
  const { grupos, preguntas, total } = usePreguntas()
  const [abierto, setAbierto] = useState(false)
  if (total === 0) return null
  if (!abierto) {
    return (
      <button type="button" class="boton boton-ancho" onClick={() => setAbierto(true)}>
        Asignar coincidencias ({total})
      </button>
    )
  }
  return (
    <section class="tarjeta pregunta-emparejado coincidencias">
      <div class="titulo-con-filtro">
        <h2>Coincidencias detectadas</h2>
        <button type="button" class="enlace" onClick={() => setAbierto(false)}>
          Cerrar
        </button>
      </div>
      <p class="secundario">
        Bizum que se parecen a tus deudas por el concepto, el importe o la fecha. Revísalos: no se
        asigna nada hasta que lo confirmas.
      </p>
      {grupos.map((g) => (
        <TarjetaGrupo key={g.grupoId + g.movimientos.length} pregunta={g} />
      ))}
      {preguntas.map((p) => (
        <TarjetaPregunta key={p.movimiento.id} pregunta={p} />
      ))}
    </section>
  )
}

function BizumSinAsignar() {
  const app = useApp()
  const lista = useMemo(() => bizumEnviadosSinAsignar(app.estado, hoyISO()), [app.estado])
  const [asignando, setAsignando] = useState<string | null>(null)
  if (lista.length === 0) return null

  return (
    <section class="tarjeta">
      <h2>Bizum enviados sin asignar</h2>
      <p class="secundario">Últimos {DIAS_BIZUM_SIN_ASIGNAR} días. Asígnalos a una persona o descártalos.</p>
      <ul class="movimientos">
        {lista.map((m) => (
          <li key={m.id} class="bizum-sin-asignar">
            <div class="fila-bizum">
              <div class="mov-texto">
                <span class="mov-concepto">{m.textoLibre ?? (m.nombreEnConcepto ? m.concepto : 'Sin texto')}</span>
                <span class="mov-detalle">{fechaCorta(m.fecha)}</span>
              </div>
              <span class="mov-importe">{eurosConSigno(m.importe)}</span>
            </div>
            {asignando === m.id ? (
              <AsignarPersona movimiento={m} alTerminar={() => setAsignando(null)} />
            ) : (
              <div class="botones">
                <button
                  type="button"
                  class="boton boton-pequeno"
                  onClick={() => void app.actualizar((e) => descartarMovimiento(e, m.id))}
                >
                  Descartar
                </button>
                <button type="button" class="boton boton-pequeno" onClick={() => setAsignando(m.id)}>
                  Asignar
                </button>
              </div>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}

// --- Ficha de persona -----------------------------------------------------------------------

function FichaPersona(props: { id: string; alVolver: () => void; alNuevaDeuda: () => void }) {
  const app = useApp()
  const persona = app.estado.personas.find((p) => p.id === props.id)
  const [confirmando, setConfirmando] = useState<string | null>(null) // id de lo que se va a borrar
  const [editandoNombre, setEditandoNombre] = useState(false)
  if (!persona) return null

  const saldo = saldoPersona(app.estado, persona.id)
  const desglose = desglosePersona(app.estado, persona.id)
  const historial = historialPersona(app.estado, persona.id)
  const movimientos = new Map(app.estado.movimientos.map((m) => [m.id, m]))

  return (
    <>
      <button type="button" class="enlace volver" onClick={props.alVolver}>
        ‹ Deudas
      </button>

      <section class="ficha-persona">
        <AvatarPersona nombre={persona.nombre} />
        {editandoNombre ? (
          <EditarNombre persona={persona} alTerminar={() => setEditandoNombre(false)} />
        ) : (
          <button type="button" class="nombre-persona" onClick={() => setEditandoNombre(true)}>
            {persona.nombre}
          </button>
        )}
        <p class="saldo-persona">
          <TextoSaldo saldo={saldo} />
        </p>
        {desglose.meDebe > 0 && desglose.leDebo > 0 && (
          <p class="secundario desglose">
            Te debe {euros(desglose.meDebe)} · le debes {euros(desglose.leDebo)}
            {desglose.pagado > 0 && ` · ya te ha pagado ${euros(desglose.pagado)}`}
            {desglose.pagado < 0 && ` · ya le has pagado ${euros(-desglose.pagado)}`} → balance{' '}
            {saldo === 0 ? 'al día' : saldo > 0 ? `te debe ${euros(saldo)}` : `le debes ${euros(-saldo)}`}
          </p>
        )}
      </section>

      <div class="botones botones-ficha">
        {saldo !== 0 &&
          (confirmando === 'saldar' ? (
            <button
              type="button"
              class="boton"
              onClick={() => {
                void app.actualizar((e) => marcarSaldada(e, persona.id, hoyISO()))
                setConfirmando(null)
              }}
            >
              Confirmar: {saldo > 0 ? 'me ha pagado' : 'le he pagado'} {euros(Math.abs(saldo))}
            </button>
          ) : (
            <button type="button" class="boton" onClick={() => setConfirmando('saldar')}>
              {desglose.meDebe > 0 && desglose.leDebo > 0 ? 'Saldar todo' : 'Marcar como saldada'}
            </button>
          ))}
        <button type="button" class="boton principal" onClick={props.alNuevaDeuda}>
          Nueva deuda
        </button>
      </div>

      <section class="tarjeta">
        <h2>Historial</h2>
        {historial.length === 0 ? (
          <p class="secundario">Sin deudas ni pagos.</p>
        ) : (
          <ul class="movimientos historial">
            {historial.map((h) => {
              const id = h.tipo === 'deuda' ? h.deuda.id : h.pago.id
              const fecha = h.tipo === 'deuda' ? h.deuda.fecha : h.pago.fecha
              const mov = h.tipo === 'pago' && h.pago.movimientoId ? movimientos.get(h.pago.movimientoId) : undefined
              return (
                <li key={id}>
                  <div class="mov-texto">
                    <span class="mov-concepto">
                      {h.tipo === 'deuda'
                        ? `${h.deuda.direccion === 'me_debe' ? 'Me debe' : 'Le debo'}: ${h.deuda.concepto || 'sin concepto'}`
                        : h.pago.redondeoDe
                          ? 'Redondeo'
                          : h.pago.importe > 0
                            ? 'Me ha pagado'
                            : 'Le he pagado'}
                    </span>
                    <span class="mov-detalle">
                      {fechaCorta(fecha)}
                      {h.tipo === 'pago' &&
                        (h.pago.redondeoDe ? ' · ajuste de céntimos' : h.pago.manual ? ' · a mano' : ` · ${mov?.textoLibre ?? mov?.tipo ?? 'banco'}`)}
                    </span>
                  </div>
                  <span class="mov-importe">{importeHistorial(h)}</span>
                  {confirmando === id ? (
                    <button
                      type="button"
                      class="boton boton-pequeno peligro relleno"
                      onClick={() => {
                        void app.actualizar((e) =>
                          h.tipo === 'deuda' ? eliminarDeuda(e, id) : eliminarPago(e, id),
                        )
                        setConfirmando(null)
                      }}
                    >
                      Eliminar
                    </button>
                  ) : (
                    <button
                      type="button"
                      class="boton-icono"
                      aria-label="Eliminar"
                      onClick={() => setConfirmando(id)}
                    >
                      ×
                    </button>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <Alias persona={persona} />

      {persona.telefonos.length > 0 && (
        <section class="tarjeta">
          <h2>Teléfonos</h2>
          <p class="secundario">{persona.telefonos.join(' · ')}</p>
        </section>
      )}
    </>
  )
}

/** Importe con el signo desde el punto de vista del saldo (+ aumenta lo que te deben). */
function importeHistorial(h: ReturnType<typeof historialPersona>[number]): string {
  if (h.tipo === 'deuda') {
    return h.deuda.direccion === 'me_debe' ? `+${euros(h.deuda.importe)}` : `−${euros(h.deuda.importe)}`
  }
  return h.pago.importe > 0 ? `−${euros(h.pago.importe)}` : `+${euros(-h.pago.importe)}`
}

function EditarNombre(props: { persona: Persona; alTerminar: () => void }) {
  const app = useApp()
  const [nombre, setNombre] = useState(props.persona.nombre)
  return (
    <form
      class="fila-formulario"
      onSubmit={(e) => {
        e.preventDefault()
        void app.actualizar((est) => renombrarPersona(est, props.persona.id, nombre))
        props.alTerminar()
      }}
    >
      <input
        type="text"
        value={nombre}
        onInput={(e) => setNombre(e.currentTarget.value)}
        aria-label="Nombre"
        autofocus
      />
      <button type="submit" class="boton" disabled={!nombre.trim()}>
        Guardar
      </button>
    </form>
  )
}

function Alias({ persona }: { persona: Persona }) {
  const app = useApp()
  const [nuevo, setNuevo] = useState('')
  return (
    <section class="tarjeta">
      <h2>Textos de sus Bizum</h2>
      <p class="secundario">
        Apodos o textos que suelen aparecer en sus Bizum o transferencias (p. ej. «Tiburon»). Sirven
        para sugerir que un Bizum es suyo.
      </p>
      {persona.aliasTexto.length > 0 && (
        <ul class="etiquetas">
          {persona.aliasTexto.map((a) => (
            <li key={a}>
              {a}
              <button
                type="button"
                aria-label={`Quitar ${a}`}
                onClick={() => void app.actualizar((e) => quitarAlias(e, persona.id, a))}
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
          if (!nuevo.trim()) return
          void app.actualizar((est) => agregarAlias(est, persona.id, nuevo))
          setNuevo('')
        }}
      >
        <input
          type="text"
          value={nuevo}
          onInput={(e) => setNuevo(e.currentTarget.value)}
          placeholder="Añadir texto"
          aria-label="Añadir texto"
          autocomplete="off"
        />
        <button type="submit" class="boton" disabled={!nuevo.trim()}>
          Añadir
        </button>
      </form>
    </section>
  )
}

// --- Nueva deuda ----------------------------------------------------------------------------

function NuevaDeuda(props: {
  personaId?: string
  alCancelar: () => void
  alGuardar: (personaId?: string) => void
}) {
  const app = useApp()
  const [personaIds, setPersonaIds] = useState<string[]>(props.personaId ? [props.personaId] : [])
  const [direccion, setDireccion] = useState<Deuda['direccion']>('me_debe')
  const [importe, setImporte] = useState('')
  const [modo, setModo] = useState<'total' | 'cada'>('total')
  const [incluirme, setIncluirme] = useState(true)
  const [concepto, setConcepto] = useState('')
  const [fecha, setFecha] = useState(hoyISO)
  const personas = personaIds
    .map((id) => app.estado.personas.find((p) => p.id === id))
    .filter((p): p is Persona => !!p)
  const n = personas.length
  const centimos = leerImporteUsuario(importe)
  const importes =
    centimos === null || n === 0
      ? []
      : n === 1
        ? [centimos]
        : modo === 'cada'
          ? personas.map(() => centimos)
          : repartirImporte(centimos, n, incluirme)
  const valido = n > 0 && importes.length === n && importes.every((x) => x > 0) && /^\d{4}-\d{2}-\d{2}$/.test(fecha)
  const minimo = Math.min(...importes)
  const maximo = Math.max(...importes)
  const porPersona = importes.length ? (minimo === maximo ? euros(minimo) : `${euros(minimo)}–${euros(maximo)}`) : ''

  return (
    <>
      <button type="button" class="enlace volver" onClick={props.alCancelar}>
        ‹ Cancelar
      </button>
      <form
        class="tarjeta formulario"
        onSubmit={(e) => {
          e.preventDefault()
          if (!valido) return
          void app.actualizar((est) =>
            n === 1
              ? crearDeuda(est, { personaId: personas[0]!.id, direccion, importe: importes[0]!, concepto, fecha })
              : crearDeudasGrupo(est, { personaIds: personas.map((p) => p.id), importes, direccion, concepto, fecha }),
          )
          props.alGuardar(n === 1 ? personas[0]!.id : undefined)
        }}
      >
        <h2>Nueva deuda</h2>

        <div class="campo">
          <span>{n > 1 ? `Personas (${n})` : 'Persona'}</span>
          {n > 0 && (
            <ul class="personas-elegidas">
              {personas.map((p) => (
                <li key={p.id} class="persona-elegida">
                  <AvatarPersona nombre={p.nombre} />
                  <span class="nombre">{p.nombre}</span>
                  <button
                    type="button"
                    class="enlace"
                    onClick={() => setPersonaIds((ids) => ids.filter((x) => x !== p.id))}
                  >
                    Quitar
                  </button>
                </li>
              ))}
            </ul>
          )}
          <SelectorPersona
            key={n}
            placeholder={n === 0 ? undefined : 'Añadir otra persona (para repartir)'}
            alElegir={(p) => setPersonaIds((ids) => (ids.includes(p.id) ? ids : [...ids, p.id]))}
            autofocus={n === 0}
          />
        </div>

        <div class="segmentado segmentado-ancho" role="group" aria-label="Dirección">
          <button type="button" aria-pressed={direccion === 'me_debe'} onClick={() => setDireccion('me_debe')}>
            {n > 1 ? 'Me deben' : 'Me debe'}
          </button>
          <button type="button" aria-pressed={direccion === 'le_debo'} onClick={() => setDireccion('le_debo')}>
            {n > 1 ? 'Les debo' : 'Le debo'}
          </button>
        </div>

        {n > 1 && (
          <div class="segmentado segmentado-ancho" role="group" aria-label="Cómo se reparte">
            <button type="button" aria-pressed={modo === 'total'} onClick={() => setModo('total')}>
              Repartir un total
            </button>
            <button type="button" aria-pressed={modo === 'cada'} onClick={() => setModo('cada')}>
              Lo mismo cada uno
            </button>
          </div>
        )}

        <label>
          {n > 1 ? (modo === 'total' ? 'Importe total (€)' : 'Importe por persona (€)') : 'Importe (€)'}
          <input
            type="text"
            inputMode="decimal"
            value={importe}
            onInput={(e) => setImporte(e.currentTarget.value)}
            placeholder="0,00"
            autocomplete="off"
          />
          {importe.trim() !== '' && centimos === null && (
            <span class="ayuda error">Escribe un importe mayor que 0, p. ej. 12,50</span>
          )}
          {n > 1 && valido && <span class="ayuda">{porPersona} cada uno</span>}
        </label>

        {n > 1 && modo === 'total' && (
          <label class="casilla">
            <input type="checkbox" checked={incluirme} onChange={(e) => setIncluirme(e.currentTarget.checked)} />
            Yo también pago mi parte (se reparte entre {n + 1})
          </label>
        )}

        <label>
          Concepto
          <input
            type="text"
            value={concepto}
            onInput={(e) => setConcepto(e.currentTarget.value)}
            placeholder="Cena, entradas…"
            autocomplete="off"
          />
          <span class="ayuda">Ayuda a reconocer sus Bizum: «cena», «cervezas»…</span>
        </label>

        <label>
          Fecha
          <input type="date" value={fecha} onInput={(e) => setFecha(e.currentTarget.value)} />
        </label>

        <button type="submit" class="boton principal" disabled={!valido}>
          Guardar
          {valido &&
            (n === 1
              ? ` · ${direccion === 'me_debe' ? 'me debe' : 'le debo'} ${euros(importes[0]!)}`
              : ` · ${n} deudas de ${porPersona}`)}
        </button>
      </form>
    </>
  )
}
