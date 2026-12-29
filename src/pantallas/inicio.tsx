import { useMemo, useState } from 'preact/hooks'
import { useApp } from '../estado/contexto'
import {
  desplazarMes,
  mesPorDefecto,
  resumenPeriodo,
  saldoActual,
} from '../estadisticas/resumen'
import { euros, eurosConSigno, fechaCorta, nombreMes } from '../utilidades/formato'
import { AvisoCopia, AvisoSincronizar } from '../componentes/aviso-copia'
import { CifraAnimada, useEntrada } from '../componentes/cifra-animada'
import { EvolucionSaldo, GastoPorCategoria, IngresosGastos, ResumenAnual } from './graficas'

/**
 * Inicio: el saldo, el mes elegido (ingresos, gastos, balance y en qué se ha gastado) y, debajo,
 * la evolución de los últimos meses. Las deudas tienen su propia pestaña.
 */
export function Inicio() {
  const { estado } = useApp()
  const entrada = useEntrada()
  const hoy = new Date().toISOString().slice(0, 10)
  const [mes, setMes] = useState(() => mesPorDefecto(estado.movimientos, hoy))

  const resumen = useMemo(
    () => resumenPeriodo(estado.movimientos, estado.categorias, mes),
    [estado.movimientos, estado.categorias, mes],
  )

  if (estado.movimientos.length === 0) {
    return (
      <section class="tarjeta vacia">
        <p>Bienvenido. Aún no hay movimientos.</p>
        <p class="secundario">
          Empieza en <a href="#/ajustes">Ajustes</a> con el Excel de movimientos de tu banco.
        </p>
      </section>
    )
  }

  const primerMes = estado.movimientos[0]!.fecha.slice(0, 7)
  const ultimoMes = estado.movimientos[estado.movimientos.length - 1]!.fecha.slice(0, 7)
  const ultimo = estado.movimientos[estado.movimientos.length - 1]!

  return (
    <div class="inicio">
      <section class="saldo-hero">
        <span class="etiqueta">Saldo actual</span>
        <CifraAnimada
          class="valor"
          partido
          valor={saldoActual(estado.movimientos) ?? 0}
          formato={euros}
          desdeCero={entrada}
        />
        <span class="nota">a {fechaCorta(ultimo.fecha)}</span>
      </section>

      <nav class="selector-mes" aria-label="Mes">
        <button
          type="button"
          class="boton-icono"
          onClick={() => setMes(desplazarMes(mes, -1))}
          disabled={mes <= primerMes}
          aria-label="Mes anterior"
        >
          ‹
        </button>
        <h2>{nombreMes(mes)}</h2>
        <button
          type="button"
          class="boton-icono"
          onClick={() => setMes(desplazarMes(mes, 1))}
          disabled={mes >= ultimoMes}
          aria-label="Mes siguiente"
        >
          ›
        </button>
      </nav>

      <section class="cifras">
        <div class="cifra ingresos">
          <span class="cifra-etiqueta">Ingresos</span>
          <CifraAnimada class="cifra-valor" valor={resumen.ingresos} formato={euros} desdeCero={entrada} />
        </div>
        <div class="cifra gastos">
          <span class="cifra-etiqueta">Gastos</span>
          <CifraAnimada class="cifra-valor" valor={resumen.gastos} formato={euros} desdeCero={entrada} />
        </div>
        <div class="cifra">
          <span class="cifra-etiqueta">Balance</span>
          <CifraAnimada
            class={resumen.balance < 0 ? 'cifra-valor gasto' : 'cifra-valor ingreso'}
            valor={resumen.balance}
            formato={eurosConSigno}
            desdeCero={entrada}
          />
        </div>
      </section>

      <AvisoSincronizar />

      <GastoPorCategoria mes={mes} />
      <IngresosGastos />
      <EvolucionSaldo />
      <ResumenAnual />

      <AvisoCopia />
    </div>
  )
}
