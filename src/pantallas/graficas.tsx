import { useEffect, useMemo, useState } from 'preact/hooks'
import type { ChartConfiguration, Plugin, ScriptableContext, TooltipItem } from 'chart.js'
import { useApp } from '../estado/contexto'
import type { Categoria } from '../estado/tipos'
import { Grafica, type Colores } from '../componentes/grafica'
import {
  anios,
  mesPorDefecto,
  mesesConDatos,
  resumenPeriodo,
  serieMensual,
  serieSaldo,
  type TotalCategoria,
} from '../estadisticas/resumen'
import { euros, eurosConSigno, fechaCorta, fechaLarga, nombreMes } from '../utilidades/formato'

const MAX_SEGMENTOS = 6 // el resto se agrupa en "Resto" (nunca más de 7 colores)
const ID_RESTO = '__resto'

const MESES_CORTOS = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic']
const mesCorto = (aaaamm: string) => {
  const [a, m] = aaaamm.split('-')
  return `${MESES_CORTOS[Number(m) - 1]} ${a!.slice(2)}`
}

/** Euros compactos para los ejes ("1,2 mil €"). */
const formatoEje = new Intl.NumberFormat('es-ES', {
  style: 'currency',
  currency: 'EUR',
  notation: 'compact',
  maximumFractionDigits: 1,
})
const eje = (c: number) => formatoEje.format(c / 100)

function escalas(colores: Colores) {
  return {
    x: {
      grid: { display: false },
      border: { display: false },
      ticks: { color: colores.ejeTexto, maxRotation: 0, autoSkipPadding: 10, font: { size: 11 } },
    },
    y: {
      grid: { color: colores.rejilla },
      border: { display: false },
      ticks: {
        color: colores.ejeTexto,
        callback: (v: string | number) => eje(Number(v)),
        maxTicksLimit: 5,
        padding: 8,
        font: { size: 11 },
      },
    },
  }
}

function tooltip(colores: Colores) {
  return {
    backgroundColor: '#1f1f23',
    titleColor: colores.texto,
    bodyColor: colores.texto2,
    footerColor: colores.texto,
    borderWidth: 0,
    cornerRadius: 12,
    padding: 12,
    boxPadding: 5,
    usePointStyle: true,
    titleFont: { weight: 600 as const },
  }
}

/** "#3b82f6" + 0.4 → "#3b82f666" */
function conAlfa(hex: string, alfa: number): string {
  return `${hex}${Math.round(alfa * 255)
    .toString(16)
    .padStart(2, '0')}`
}

/** Relleno en degradado vertical (de `arriba` a `abajo` de opacidad). */
function degradado<T extends 'bar' | 'line'>(color: string, arriba: number, abajo: number) {
  return ({ chart }: ScriptableContext<T>) => {
    const area = chart.chartArea
    if (!area) return conAlfa(color, arriba)
    const g = chart.ctx.createLinearGradient(0, area.top, 0, area.bottom)
    g.addColorStop(0, conAlfa(color, arriba))
    g.addColorStop(1, conAlfa(color, abajo))
    return g
  }
}

/** Línea vertical discontinua en el punto que se está mirando. */
function lineaGuia(colores: Colores): Plugin<'line'> {
  return {
    id: 'lineaGuia',
    afterDatasetsDraw(chart) {
      const activos = chart.tooltip?.getActiveElements()
      if (!activos?.length) return
      const x = activos[0]!.element.x
      const { top, bottom } = chart.chartArea
      const ctx = chart.ctx
      ctx.save()
      ctx.strokeStyle = colores.texto3
      ctx.lineWidth = 1
      ctx.setLineDash([3, 4])
      ctx.beginPath()
      ctx.moveTo(x, top)
      ctx.lineTo(x, bottom)
      ctx.stroke()
      ctx.restore()
    },
  }
}

export function Graficas() {
  const { estado } = useApp()

  if (estado.movimientos.length === 0) {
    return (
      <section class="tarjeta vacia">
        <p>Aún no hay datos que dibujar.</p>
        <p class="secundario">
          <a href="#/ajustes">Importa un extracto</a> para ver las gráficas.
        </p>
      </section>
    )
  }

  return (
    <>
      <IngresosGastos />
      <GastoPorCategoria />
      <EvolucionSaldo />
      <ResumenAnual />
    </>
  )
}

// --- Barras: ingresos y gastos por mes, una al lado de otra ---------------------------

function IngresosGastos() {
  const { estado } = useApp()
  const hoy = new Date().toISOString().slice(0, 10)
  const serie = useMemo(() => {
    const meses = mesesConDatos(estado.movimientos, mesPorDefecto(estado.movimientos, hoy), 12)
    return serieMensual(estado.movimientos, estado.categorias, meses)
  }, [estado.movimientos, estado.categorias, hoy])

  const totalIngresos = serie.reduce((s, x) => s + x.ingresos, 0)
  const totalGastos = serie.reduce((s, x) => s + x.gastos, 0)
  const meses = serie.length

  const crear = (colores: Colores): ChartConfiguration<'bar'> => ({
    type: 'bar',
    data: {
      labels: serie.map((s) => mesCorto(s.mes)),
      datasets: [
        { label: 'Ingresos', data: serie.map((s) => s.ingresos), backgroundColor: colores.ingreso, hoverBackgroundColor: colores.ingresoHover },
        { label: 'Gastos', data: serie.map((s) => s.gastos), backgroundColor: colores.gasto, hoverBackgroundColor: colores.gastoHover },
      ].map((d) => ({
        ...d,
        borderRadius: 6,
        borderSkipped: 'bottom' as const,
        maxBarThickness: 22,
        categoryPercentage: 0.7,
        barPercentage: 0.88,
      })),
    },
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: escalas(colores),
      plugins: {
        legend: { display: false }, // la leyenda son las cifras de arriba
        tooltip: {
          ...tooltip(colores),
          callbacks: {
            title: (items: TooltipItem<'bar'>[]) => nombreMes(serie[items[0]!.dataIndex]!.mes),
            label: (i: TooltipItem<'bar'>) => ` ${i.dataset.label}: ${euros(i.parsed.y ?? 0)}`,
            footer: (items: TooltipItem<'bar'>[]) =>
              `Balance: ${eurosConSigno(serie[items[0]!.dataIndex]!.balance)}`,
          },
        },
      },
    },
  })

  return (
    <section class="tarjeta">
      <h2>Ingresos y gastos</h2>
      <p class="secundario">
        {meses === 1 ? nombreMes(serie[0]!.mes) : `Últimos ${meses} meses`}
      </p>
      <div class="resumen-flujo">
        <div>
          <span class="leyenda-punto" style={{ '--color-leyenda': 'var(--serie-ingreso)' }}>
            Ingresos
          </span>
          <strong>{euros(totalIngresos)}</strong>
        </div>
        <div>
          <span class="leyenda-punto" style={{ '--color-leyenda': 'var(--serie-gasto)' }}>
            Gastos
          </span>
          <strong>{euros(totalGastos)}</strong>
        </div>
        <div>
          <span class="leyenda-punto leyenda-balance">Balance</span>
          <strong class={totalIngresos - totalGastos < 0 ? 'gasto' : 'ingreso'}>
            {eurosConSigno(totalIngresos - totalGastos)}
          </strong>
        </div>
      </div>
      <Grafica
        crear={crear}
        clave={JSON.stringify(serie)}
        alto={220}
        descripcion={`Gráfica de barras con los ingresos y gastos de cada mes. Total ingresos ${euros(totalIngresos)}, gastos ${euros(totalGastos)}`}
      />
    </section>
  )
}

// --- Donut: gasto por categoría -------------------------------------------------------

function agrupar(lista: TotalCategoria[]): TotalCategoria[] {
  if (lista.length <= MAX_SEGMENTOS + 1) return lista
  const resto = lista.slice(MAX_SEGMENTOS).reduce((s, x) => s + x.importe, 0)
  return [...lista.slice(0, MAX_SEGMENTOS), { categoriaId: ID_RESTO, importe: resto }]
}

function GastoPorCategoria() {
  const { estado } = useApp()
  const hoy = new Date().toISOString().slice(0, 10)
  const [modo, setModo] = useState<'mes' | 'anio'>('mes')
  const meses = useMemo(
    () => [...new Set(estado.movimientos.map((m) => m.fecha.slice(0, 7)))].sort().reverse(),
    [estado.movimientos],
  )
  const listaAnios = useMemo(() => anios(estado.movimientos), [estado.movimientos])
  const [mes, setMes] = useState(() => mesPorDefecto(estado.movimientos, hoy))
  const [anio, setAnio] = useState(() => listaAnios[0] ?? hoy.slice(0, 4))
  const periodo = modo === 'mes' ? mes : anio

  const resumen = useMemo(
    () => resumenPeriodo(estado.movimientos, estado.categorias, periodo),
    [estado.movimientos, estado.categorias, periodo],
  )
  const segmentos = agrupar(resumen.gastosPorCategoria)
  const porId = new Map(estado.categorias.map((c) => [c.id, c]))
  const info = (id: string): Pick<Categoria, 'nombre' | 'color'> | undefined =>
    id === ID_RESTO ? { nombre: 'Resto', color: 'var(--serie-resto)' } : porId.get(id)
  const total = resumen.gastos

  const crear = (colores: Colores): ChartConfiguration<'doughnut'> => ({
    type: 'doughnut',
    data: {
      labels: segmentos.map((s) => info(s.categoriaId)?.nombre ?? '—'),
      datasets: [
        {
          data: segmentos.map((s) => s.importe),
          backgroundColor: segmentos.map((s) =>
            s.categoriaId === ID_RESTO ? colores.resto : (porId.get(s.categoriaId)?.color ?? colores.resto),
          ),
          borderWidth: 2,
          borderColor: colores.superficie,
          hoverBorderColor: colores.superficie,
          hoverOffset: 4,
        },
      ],
    },
    options: {
      maintainAspectRatio: false,
      cutout: '72%',
      layout: { padding: 6 },
      plugins: {
        legend: { display: false }, // la leyenda es la lista de debajo (con importes y %)
        tooltip: {
          ...tooltip(colores),
          callbacks: {
            label: (i: TooltipItem<'doughnut'>) =>
              ` ${i.label}: ${euros(i.parsed)} (${porcentaje(i.parsed, total)})`,
          },
        },
      },
    },
  })

  return (
    <section class="tarjeta">
      <h2>Gasto por categoría</h2>
      <div class="filtros-grafica">
        <div class="segmentado" role="group" aria-label="Periodo">
          <button type="button" aria-pressed={modo === 'mes'} onClick={() => setModo('mes')}>
            Mes
          </button>
          <button type="button" aria-pressed={modo === 'anio'} onClick={() => setModo('anio')}>
            Año
          </button>
        </div>
        {modo === 'mes' ? (
          <select value={mes} onChange={(e) => setMes(e.currentTarget.value)} aria-label="Mes">
            {!meses.includes(mes) && <option value={mes}>{nombreMes(mes)}</option>}
            {meses.map((m) => (
              <option key={m} value={m}>
                {nombreMes(m)}
              </option>
            ))}
          </select>
        ) : (
          <select value={anio} onChange={(e) => setAnio(e.currentTarget.value)} aria-label="Año">
            {listaAnios.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        )}
      </div>

      {total <= 0 ? (
        <p class="secundario">No hay gastos en este periodo.</p>
      ) : (
        <>
          <div class="donut">
            <Grafica
              crear={crear}
              clave={JSON.stringify([segmentos, porId.size, [...porId.values()].map((c) => c.color + c.nombre)])}
              alto={220}
              descripcion={`Gráfica circular del gasto por categoría: total ${euros(total)}`}
            />
            <div class="donut-centro" aria-hidden="true">
              <span class="secundario">Total</span>
              <strong>{euros(total)}</strong>
            </div>
          </div>
          <ul class="leyenda">
            {segmentos.map((s) => {
              const c = info(s.categoriaId)
              return (
                <li key={s.categoriaId}>
                  <span class="punto" style={{ background: c?.color }} aria-hidden="true" />
                  <span class="leyenda-nombre">{c?.nombre ?? '—'}</span>
                  <span class="leyenda-valor">{euros(s.importe)}</span>
                  <span class="leyenda-pct">{porcentaje(s.importe, total)}</span>
                  <span class="leyenda-barra" aria-hidden="true">
                    <span style={{ width: `${(s.importe / segmentos[0]!.importe) * 100}%`, background: c?.color }} />
                  </span>
                </li>
              )
            })}
          </ul>
        </>
      )}
    </section>
  )
}

// --- Línea: evolución del saldo (con botones para moverse en el tiempo) -------------------

const RANGOS = [
  { id: '1m', texto: '1M', dias: 30 },
  { id: '3m', texto: '3M', dias: 91 },
  { id: '6m', texto: '6M', dias: 182 },
  { id: '1a', texto: '1A', dias: 365 },
  { id: 'todo', texto: 'Todo', dias: Infinity },
] as const
type IdRango = (typeof RANGOS)[number]['id']

function sumarDias(iso: string, dias: number): string {
  const [a, m, d] = iso.split('-').map(Number) as [number, number, number]
  return new Date(Date.UTC(a, m - 1, d + dias)).toISOString().slice(0, 10)
}

function EvolucionSaldo() {
  const { estado } = useApp()
  // Un punto por cada día con movimientos: la línea se ve fluida, sin escalones.
  const serie = useMemo(() => serieSaldo(estado.movimientos), [estado.movimientos])
  const [rango, setRango] = useState<IdRango>('3m')
  const [atras, setAtras] = useState(0) // cuántos periodos hacia atrás desde el último
  useEffect(() => setAtras(0), [serie.length, rango])

  if (serie.length === 0) return null

  const primera = serie[0]!.fecha
  const ultima = serie[serie.length - 1]!.fecha
  const dias = RANGOS.find((r) => r.id === rango)!.dias
  const todo = !Number.isFinite(dias)
  const fin = todo ? ultima : sumarDias(ultima, -atras * dias)
  const inicio = todo ? primera : sumarDias(fin, -(dias - 1))

  // Puntos visibles (y el anterior al periodo, para que la línea entre desde el borde).
  let i0 = serie.findIndex((p) => p.fecha >= inicio)
  let i1 = serie.length - 1
  while (i1 > 0 && serie[i1]!.fecha > fin) i1--
  if (i0 < 0 || i0 > i1) i0 = i1
  const desde = i0 > 0 && !todo ? i0 - 1 : i0
  const visibles = serie.slice(desde, i1 + 1)
  const saldoInicial = i0 > 0 ? serie[i0 - 1]!.saldo : serie[0]!.saldo
  const saldoFinal = serie[i1]!.saldo
  const valores = visibles.map((p) => p.saldo)
  const min = Math.min(...valores)
  const max = Math.max(...valores)
  const margen = Math.max((max - min) * 0.15, 500)

  const crear = (colores: Colores): ChartConfiguration<'line'> => ({
    type: 'line',
    data: {
      labels: visibles.map((s) => fechaCorta(s.fecha).slice(0, 5)),
      datasets: [
        {
          label: 'Saldo',
          data: valores,
          borderColor: colores.saldo,
          backgroundColor: degradado<'line'>(colores.saldo, 0.3, 0),
          fill: 'start',
          borderWidth: 2.5,
          cubicInterpolationMode: 'monotone', // curva suave que no se pasa de los valores reales
          pointRadius: visibles.length <= 31 ? 2.5 : 0,
          pointBackgroundColor: colores.saldo,
          pointHoverRadius: 5,
          pointHoverBorderWidth: 2,
          pointHoverBackgroundColor: colores.saldo,
          pointHoverBorderColor: '#000',
        },
      ],
    },
    plugins: [lineaGuia(colores)],
    options: {
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      scales: {
        ...escalas(colores),
        x: { ...escalas(colores).x, ticks: { ...escalas(colores).x.ticks, maxTicksLimit: 6 } },
        y: {
          ...escalas(colores).y,
          suggestedMin: Math.floor((min - margen) / 1000) * 1000,
          suggestedMax: Math.ceil((max + margen) / 1000) * 1000,
        },
      },
      plugins: {
        legend: { display: false }, // una sola serie: el título la nombra
        tooltip: {
          ...tooltip(colores),
          callbacks: {
            title: (items: TooltipItem<'line'>[]) => fechaLarga(visibles[items[0]!.dataIndex]!.fecha),
            label: (i: TooltipItem<'line'>) => ` Saldo: ${euros(i.parsed.y ?? 0)}`,
          },
        },
      },
    },
  })

  const hayAntes = !todo && inicio > primera
  const etiquetaPeriodo = `${fechaCorta(inicio < primera ? primera : inicio)} – ${fechaCorta(fin)}`

  return (
    <section class="tarjeta">
      <div class="cabecera-grafica">
        <div>
          <h2>Evolución del saldo</h2>
          <p class="secundario">{etiquetaPeriodo}</p>
        </div>
        <div class="cifra-grafica">
          <strong>{euros(saldoFinal)}</strong>
          <span class={saldoFinal - saldoInicial < 0 ? 'gasto' : 'ingreso'}>
            {eurosConSigno(saldoFinal - saldoInicial)}
          </span>
        </div>
      </div>
      <div class="segmentado rangos" role="group" aria-label="Periodo visible">
        {RANGOS.map((r) => (
          <button key={r.id} type="button" aria-pressed={rango === r.id} onClick={() => setRango(r.id)}>
            {r.texto}
          </button>
        ))}
      </div>
      <Grafica
        crear={crear}
        clave={JSON.stringify([desde, i1, serie.length, saldoFinal])}
        alto={210}
        descripcion={`Gráfica de línea del saldo del ${etiquetaPeriodo}: de ${euros(saldoInicial)} a ${euros(saldoFinal)}`}
      />
      {!todo && (
        <div class="navegacion-saldo">
          <button
            type="button"
            class="boton boton-pequeno"
            disabled={!hayAntes}
            onClick={() => setAtras(atras + 1)}
          >
            ‹ Anterior
          </button>
          <button
            type="button"
            class="boton boton-pequeno"
            disabled={atras === 0}
            onClick={() => setAtras(atras - 1)}
          >
            Siguiente ›
          </button>
        </div>
      )}
    </section>
  )
}

// --- Resumen anual (tabla) ------------------------------------------------------------------

function ResumenAnual() {
  const { estado } = useApp()
  const listaAnios = useMemo(() => anios(estado.movimientos), [estado.movimientos])
  const [anio, setAnio] = useState(() => listaAnios[0]!)
  const r = useMemo(
    () => resumenPeriodo(estado.movimientos, estado.categorias, anio),
    [estado.movimientos, estado.categorias, anio],
  )
  const porId = new Map(estado.categorias.map((c) => [c.id, c]))

  const filas = (lista: TotalCategoria[], total: number) =>
    lista.map((t) => {
      const c = porId.get(t.categoriaId)
      return (
        <tr key={t.categoriaId}>
          <th scope="row">
            <span class="punto" style={{ background: c?.color }} aria-hidden="true" />
            {c?.nombre ?? '—'}
          </th>
          <td>{euros(t.importe)}</td>
          <td>{porcentaje(t.importe, total)}</td>
        </tr>
      )
    })

  return (
    <section class="tarjeta">
      <div class="titulo-con-filtro">
        <h2>Resumen anual</h2>
        <select value={anio} onChange={(e) => setAnio(e.currentTarget.value)} aria-label="Año">
          {listaAnios.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </div>
      <table class="tabla-resumen">
        <thead>
          <tr>
            <th scope="col">Gastos</th>
            <th scope="col">Importe</th>
            <th scope="col">%</th>
          </tr>
        </thead>
        <tbody>{filas(r.gastosPorCategoria, r.gastos)}</tbody>
        <tfoot>
          <tr>
            <th scope="row">Total gastos</th>
            <td>{euros(r.gastos)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
      <table class="tabla-resumen">
        <thead>
          <tr>
            <th scope="col">Ingresos</th>
            <th scope="col">Importe</th>
            <th scope="col">%</th>
          </tr>
        </thead>
        <tbody>{filas(r.ingresosPorCategoria, r.ingresos)}</tbody>
        <tfoot>
          <tr>
            <th scope="row">Total ingresos</th>
            <td>{euros(r.ingresos)}</td>
            <td />
          </tr>
          <tr>
            <th scope="row">Balance</th>
            <td>{euros(r.balance)}</td>
            <td />
          </tr>
        </tfoot>
      </table>
    </section>
  )
}

function porcentaje(parte: number, total: number): string {
  if (total <= 0) return '—'
  return `${((parte / total) * 100).toLocaleString('es-ES', { maximumFractionDigits: 1 })} %`
}
