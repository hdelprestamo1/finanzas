// Solo presentación: muestra un importe ya formateado («1.647,72 €») con los céntimos
// más pequeños y apagados, para que la cifra importante se lea de un vistazo.
// No calcula nada: recibe el texto tal cual lo devuelve `euros()` o `eurosConSigno()`.

export function ImportePartido(props: { texto: string; class?: string; oculto?: boolean }) {
  const clase = props.class ? `importe-partido ${props.class}` : 'importe-partido'
  const coma = props.texto.lastIndexOf(',')
  const oculto = props.oculto ? true : undefined
  if (coma < 0) return <span class={clase} aria-hidden={oculto}>{props.texto}</span>
  return (
    <span class={clase} aria-hidden={oculto}>
      {props.texto.slice(0, coma)}
      <span class="decimales">{props.texto.slice(coma)}</span>
    </span>
  )
}
