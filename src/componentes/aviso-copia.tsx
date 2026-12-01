import { useApp } from '../estado/contexto'
import { useSincronizacion } from '../copias/sincronizacion'
import { BotonGuardarCopia, DIAS_AVISO_COPIA, copiaPendiente, fechaHora } from './copias'

/** Inicio: avisos de sincronización y de copia antigua (§5.4, §11). */
export function AvisoCopia() {
  const { estado } = useApp()
  const s = useSincronizacion()
  const e = s.estado

  if (e.tipo === 'sin-permiso') {
    return (
      <section class="tarjeta aviso-sincronizacion">
        <p>
          Para sincronizar con la carpeta <strong>{e.carpeta}</strong>, el navegador necesita tu permiso
          de nuevo.
        </p>
        <button type="button" class="boton principal" onClick={() => void s.reanudar()}>
          Permitir y sincronizar
        </button>
      </section>
    )
  }
  if (e.tipo === 'contrasena' || e.tipo === 'error') {
    return (
      <section class="tarjeta aviso-sincronizacion">
        <p>
          {e.tipo === 'contrasena'
            ? 'Hay una copia de otro dispositivo que necesita tu contraseña para sincronizarse.'
            : e.mensaje}
        </p>
        <a class="boton" href="#/ajustes">
          Ir a Ajustes
        </a>
      </section>
    )
  }
  if (!copiaPendiente(estado.ultimaCopia)) return null

  return (
    <section class="tarjeta aviso-sincronizacion">
      <p>
        {estado.ultimaCopia
          ? `Tu última copia de seguridad es del ${fechaHora(estado.ultimaCopia)}, hace más de ${DIAS_AVISO_COPIA} días.`
          : 'Aún no has hecho ninguna copia de seguridad.'}{' '}
        Si pierdes o cambias de móvil, es la única forma de recuperar tus datos.
      </p>
      <div class="botones">
        <a class="boton" href="#/ajustes">
          Más opciones
        </a>
        <BotonGuardarCopia clase="boton principal" />
      </div>
    </section>
  )
}

/** Tras importar un extracto (§8.1, paso 7). */
export function RecordatorioCopia() {
  const s = useSincronizacion()
  if (s.estado.tipo === 'al-dia' || s.estado.tipo === 'sincronizando') {
    return (
      <div class="aviso aviso-info">
        Se guardará automáticamente en tu carpeta <strong>{s.estado.carpeta}</strong>.
      </div>
    )
  }
  return (
    <div class="aviso aviso-info recordatorio-copia">
      <span>
        Recuerda guardar una <strong>copia de seguridad</strong> (y llevarla al otro dispositivo).
      </span>
      <BotonGuardarCopia texto="Guardar copia ahora" />
    </div>
  )
}
