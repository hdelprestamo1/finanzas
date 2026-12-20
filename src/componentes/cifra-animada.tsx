// Solo presentación: cifras con rodillos que giran, como un cuentakilómetros. No cambia
// ningún cálculo: recibe el importe ya calculado (en céntimos) y su formato de siempre.
//
// - Al abrir la app (o desbloquearla) cada dígito da dos vueltas completas antes de pararse
//   en su número, y se van parando de izquierda a derecha.
// - Después, si el valor cambia (otro mes), cada dígito rueda directamente al nuevo.
// - Con «reducir movimiento» activado en el sistema, las cifras aparecen sin girar.

import { useEffect, useState } from 'preact/hooks'

const VUELTAS = 3 // la tira lleva 3 vueltas de 0–9: al entrar se recorren 2 completas
const DIGITOS = Array.from({ length: VUELTAS * 10 }, (_, i) => i % 10)
const reducirMovimiento = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// La entrada girando solo se hace una vez por apertura de la app (ver marcarApertura).
let entradaPendiente = true

/** Lo llama la app al abrirse o desbloquearse: la próxima vez que se vea Inicio, entra girando. */
export function marcarApertura(): void {
  entradaPendiente = true
}

/** ¿Toca la animación de entrada? Se consume la primera vez que se pregunta tras abrir. */
export function useEntrada(): boolean {
  const [entrada] = useState(() => {
    const toca = entradaPendiente && !reducirMovimiento()
    entradaPendiente = false
    return toca
  })
  return entrada
}

/** Un dígito: tira vertical de números que se desplaza hasta el que toca. */
function Rodillo(props: { digito: number; enReposo: boolean; orden: number }) {
  // En reposo (antes de girar) la tira está en el primer 0; después, en la última vuelta.
  const posicion = props.enReposo ? 0 : (VUELTAS - 1) * 10 + props.digito
  return (
    <span class="rodillo">
      <span
        class="rodillo-tira"
        style={{
          transform: `translateY(calc(${-posicion} * var(--alto-cifra)))`,
          transitionDuration: `${0.9 + props.orden * 0.12}s`,
        }}
      >
        {DIGITOS.map((d, i) => (
          <span key={i}>{d}</span>
        ))}
      </span>
    </span>
  )
}

/** Texto con sus dígitos en rodillos (las claves van desde la derecha: unidades con unidades). */
function Rodillos(props: { texto: string; enReposo: boolean; desde: number }) {
  const caracteres = [...props.texto]
  let orden = props.desde
  return (
    <>
      {caracteres.map((c, i) => {
        const clave = caracteres.length - i
        if (c >= '0' && c <= '9') {
          return <Rodillo key={clave} digito={Number(c)} enReposo={props.enReposo} orden={orden++} />
        }
        return (
          <span key={clave} class="rodillo-fijo">
            {c}
          </span>
        )
      })}
    </>
  )
}

export function CifraAnimada(props: {
  valor: number
  formato: (centimos: number) => string
  desdeCero: boolean
  class?: string
  /** Euros grandes y céntimos pequeños (para el saldo). */
  partido?: boolean
}) {
  // Al entrar, primero se pinta en reposo y en el fotograma siguiente se suelta el giro.
  const [enReposo, setEnReposo] = useState(props.desdeCero)
  useEffect(() => {
    if (!enReposo) return
    let segundo = 0
    const primero = requestAnimationFrame(() => {
      segundo = requestAnimationFrame(() => setEnReposo(false))
    })
    return () => {
      cancelAnimationFrame(primero)
      cancelAnimationFrame(segundo)
    }
  }, [])

  const texto = props.formato(props.valor)
  const coma = props.partido ? texto.lastIndexOf(',') : -1
  const clase = ['cifra-giratoria', props.partido && 'importe-partido', props.class].filter(Boolean).join(' ')
  const digitosEnteros = [...(coma < 0 ? texto : texto.slice(0, coma))].filter((c) => c >= '0' && c <= '9').length

  // Los rodillos son solo visuales; el lector de pantalla lee directamente el valor final.
  return (
    <>
      <span class={clase} aria-hidden="true">
        {coma < 0 ? (
          <Rodillos texto={texto} enReposo={enReposo} desde={0} />
        ) : (
          <>
            <Rodillos texto={texto.slice(0, coma)} enReposo={enReposo} desde={0} />
            <span class="decimales">
              <Rodillos texto={texto.slice(coma)} enReposo={enReposo} desde={digitosEnteros} />
            </span>
          </>
        )}
      </span>
      <span class="solo-lector">{texto}</span>
    </>
  )
}
