import { useMemo, useState } from 'preact/hooks'
import { useApp } from '../estado/contexto'
import {
  asignarGrupo,
  preguntasGrupo,
  preguntasPendientes,
  type Candidato,
  type Pregunta,
  type PreguntaGrupo,
} from '../deudas/emparejado'
import { asignarMovimiento, descartarMovimiento, saldarConMovimiento } from '../deudas/operaciones'
import { desglosePersona } from '../deudas/saldos'
import { euros, eurosConSigno, fechaCorta } from '../utilidades/formato'
import { AsignarPersona } from './personas'

/** Preguntas de grupo e individuales, en el orden en que se muestran. */
export function usePreguntas(): { grupos: PreguntaGrupo[]; preguntas: Pregunta[]; total: number } {
  const { estado } = useApp()
  return useMemo(() => {
    const grupos = preguntasGrupo(estado)
    const preguntas = preguntasPendientes(estado)
    return { grupos, preguntas, total: grupos.length + preguntas.length }
  }, [estado])
}

/** Muestra la primera pregunta pendiente; al responderla aparece la siguiente (§10.3). */
export function PreguntasEmparejado() {
  const { grupos, preguntas, total } = usePreguntas()
  if (total === 0) return null
  return (
    <section class="tarjeta pregunta-emparejado">
      <div class="titulo-con-filtro">
        <h2>¿Es un pago?</h2>
        {total > 1 && <span class="contador">1 de {total}</span>}
      </div>
      {grupos.length > 0 ? (
        <TarjetaGrupo key={grupos[0]!.grupoId} pregunta={grupos[0]!} />
      ) : (
        <TarjetaPregunta key={preguntas[0]!.movimiento.id} pregunta={preguntas[0]!} />
      )}
    </section>
  )
}

/** Por qué se sugiere: «El concepto se parece a «Cena viernes» (15,00 €)». */
function textoMotivo(c: Candidato, importe: number, desglose: string): string | null {
  if (c.saldarTodo) {
    const balance = Math.abs(c.saldo)
    const centimos = balance !== importe ? ` La diferencia de ${euros(Math.abs(balance - importe))} se da por redondeo.` : ''
    return `Es todo lo pendiente entre vosotros (${desglose}). Si aceptas, quedáis en paz.${centimos}`
  }
  const d = c.deuda
  const redondeo =
    d && d.importe !== importe ? ` La diferencia de ${euros(Math.abs(d.importe - importe))} se da por redondeo.` : ''
  switch (c.motivo) {
    case 'concepto':
      return d ? `El concepto se parece a «${d.concepto}» (${euros(d.importe)}).${redondeo}` : null
    case 'importe':
      return d
        ? `${redondeo ? 'Casi el mismo importe que' : 'Mismo importe que'} «${d.concepto || 'sin concepto'}» (${euros(d.importe)}).${redondeo}`
        : 'Coincide con lo pendiente.'
    case 'alias':
      return 'Coincide con un texto suyo de otros Bizum.'
    case 'nombre':
      return 'Aparece su nombre.'
  }
}

/** «te debe 40,00 € y le debes 22,00 €» (solo las partes que existen). */
function textoDesglose(estado: Parameters<typeof desglosePersona>[0], personaId: string): string {
  const { meDebe, leDebo, pagado } = desglosePersona(estado, personaId)
  const partes = [
    meDebe ? `te debe ${euros(meDebe)}` : '',
    leDebo ? `le debes ${euros(leDebo)}` : '',
    pagado > 0 ? `ya te ha pagado ${euros(pagado)}` : pagado < 0 ? `ya le has pagado ${euros(-pagado)}` : '',
  ].filter(Boolean)
  return partes.join(', ')
}

function textoSaldo(c: Candidato): string {
  return c.saldo > 0 ? `te debe ${euros(c.saldo)}` : `le debes ${euros(-c.saldo)}`
}

export function TarjetaPregunta({ pregunta }: { pregunta: Pregunta }) {
  const app = useApp()
  const [otra, setOtra] = useState(false)
  const { movimiento: m, candidatos } = pregunta
  const recibido = m.importe > 0
  const tipo =
    m.tipo === 'bizum'
      ? `Bizum ${recibido ? 'recibido' : 'enviado'}`
      : `Transferencia ${recibido ? 'recibida' : 'enviada'}`
  const texto = m.textoLibre ?? m.nombreEnConcepto ?? 'sin texto'
  const unico = candidatos.length === 1 ? candidatos[0]! : null

  const asignar = (c: Pick<Candidato, 'persona' | 'deuda' | 'saldarTodo'>) =>
    void app.actualizar((e) =>
      c.saldarTodo
        ? saldarConMovimiento(e, m.id, c.persona.id)
        : asignarMovimiento(e, m.id, c.persona.id, undefined, c.deuda?.id),
    )
  const motivo = unico ? textoMotivo(unico, Math.abs(m.importe), textoDesglose(app.estado, unico.persona.id)) : null

  return (
    <div class="pregunta-cuerpo">
      <p class="pregunta-movimiento">
        {tipo},{' '}
        <strong class={recibido ? 'ingreso' : undefined}>{eurosConSigno(m.importe)}</strong> —{' '}
        <em>{texto}</em> ({fechaCorta(m.fecha)})
      </p>

      {otra ? (
        <AsignarPersona movimiento={m} alTerminar={() => setOtra(false)} />
      ) : unico ? (
        <>
          <p>
            ¿Es {recibido ? 'un pago de' : 'un pago a'} <strong>{unico.persona.nombre}</strong> (
            {textoSaldo(unico)})?
            {motivo && <span class="secundario"> {motivo}</span>}
          </p>
          <div class="botones botones-pregunta">
            <button type="button" class="boton" onClick={() => setOtra(true)}>
              Es de otra persona…
            </button>
            <button
              type="button"
              class="boton"
              onClick={() => void app.actualizar((e) => descartarMovimiento(e, m.id))}
            >
              No
            </button>
            <button type="button" class="boton principal" onClick={() => asignar(unico)}>
              {unico.saldarTodo ? 'Sí, saldar todo' : 'Sí'}
            </button>
          </div>
        </>
      ) : (
        <>
          <p>¿De quién es?</p>
          <ul class="opciones-candidatos">
            {candidatos.map((c) => (
              <li key={c.persona.id}>
                <button type="button" class="boton" onClick={() => asignar(c)}>
                  <span>{c.persona.nombre}</span>
                  <span class="secundario">{c.deuda ? `«${c.deuda.concepto || 'sin concepto'}» · ` : ''}{textoSaldo(c)}</span>
                </button>
              </li>
            ))}
          </ul>
          <div class="botones botones-pregunta">
            <button type="button" class="boton" onClick={() => setOtra(true)}>
              Otra persona…
            </button>
            <button
              type="button"
              class="boton"
              onClick={() => void app.actualizar((e) => descartarMovimiento(e, m.id))}
            >
              Ninguna
            </button>
          </div>
        </>
      )}
    </div>
  )
}

/**
 * Pago de grupo: «Han llegado 3 de 4 pagos de «Cena viernes». ¿Quién falta?». Una sola
 * pregunta para todos los Bizum de ese gasto, aunque no digan quién los envía.
 */
export function TarjetaGrupo({ pregunta }: { pregunta: PreguntaGrupo }) {
  const app = useApp()
  const { pendientes, movimientos } = pregunta
  const nombres = new Map(app.estado.personas.map((p) => [p.id, p.nombre]))
  const faltanCuantos = pendientes.length - movimientos.length
  const [faltan, setFaltan] = useState<string[]>([])
  const listo = faltan.length === faltanCuantos
  const nombre = (id: string) => nombres.get(id) ?? '¿?'

  const alternar = (id: string) =>
    setFaltan((f) => (f.includes(id) ? f.filter((x) => x !== id) : f.length < faltanCuantos ? [...f, id] : f))

  return (
    <div class="pregunta-cuerpo">
      <p class="pregunta-movimiento">
        Han llegado <strong>{movimientos.length} de {pendientes.length}</strong>{' '}
        {pendientes.length === 1 ? 'pago' : 'pagos'} de <strong>«{pregunta.concepto || 'sin concepto'}»</strong>{' '}
        ({fechaCorta(pregunta.fecha)}
        {pregunta.total > pendientes.length && `, ${pregunta.total - pendientes.length} ya pagados`}).
      </p>
      <ul class="lista-compacta">
        {movimientos.map((m) => (
          <li key={m.id}>
            <strong class="ingreso">{eurosConSigno(m.importe)}</strong> — <em>{m.textoLibre ?? m.nombreEnConcepto ?? 'sin texto'}</em>{' '}
            <span class="secundario">({fechaCorta(m.fecha)})</span>
          </li>
        ))}
      </ul>

      {faltanCuantos === 0 ? (
        <p>
          Ya han pagado todos: {pendientes.map((d) => nombre(d.personaId)).join(', ')}.
        </p>
      ) : (
        <>
          <p>
            ¿Quién falta por pagar? Elige {faltanCuantos === 1 ? 'una persona' : `${faltanCuantos} personas`}.
          </p>
          <ul class="opciones-candidatos">
            {pendientes.map((d) => (
              <li key={d.id}>
                <button
                  type="button"
                  class="boton"
                  aria-pressed={faltan.includes(d.personaId)}
                  onClick={() => alternar(d.personaId)}
                >
                  <span>{nombre(d.personaId)}</span>
                  <span class="secundario">{euros(d.importe)}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}

      <div class="botones botones-pregunta">
        <button
          type="button"
          class="boton"
          onClick={() =>
            void app.actualizar((e) => movimientos.reduce((acc, m) => descartarMovimiento(acc, m.id), e))
          }
        >
          No son de esto
        </button>
        <button
          type="button"
          class="boton principal"
          disabled={!listo}
          onClick={() => void app.actualizar((e) => asignarGrupo(e, pregunta, faltan))}
        >
          Asignar
        </button>
      </div>
    </div>
  )
}
