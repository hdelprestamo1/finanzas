// Modelo de datos (§7, especificación v3). Importes y saldos siempre en céntimos (enteros).
import { categoriasPorDefecto } from '../categorias/porDefecto'

export type TipoMovimiento =
  | 'tarjeta' // "COMPRA T.C. ..."
  | 'tarjeta_diferida' // compras sin prefijo (online, extranjero, suscripciones, viajes)
  | 'devolucion' // "DEVOLUCION T.P.V. ..."
  | 'bizum' // "ENVIO BIZUM ..." (dirección por el signo)
  | 'transferencia' // "TRANSF. ..." (enviada) / "OP.NET ..." (recibida)
  | 'otro' // prefijo desconocido con importe positivo

export interface Movimiento {
  /** Fecha ISO de su último cambio (para fusionar dispositivos: gana el más reciente). */
  modificado?: string
  id: string
  fecha: string // aaaa-mm-dd (fecha de operación; el extracto no trae hora)
  fechaValor: string
  importe: number // céntimos; positivo = entra, negativo = sale
  saldo: number // céntimos; saldo tras el movimiento (viene en el Excel)
  concepto: string // texto original, sin espacios finales
  tipo: TipoMovimiento
  comercio?: string
  /** Texto escrito por quien hizo el Bizum o la transferencia (null = texto por defecto). */
  textoLibre?: string | null
  nombreEnConcepto?: string
  personaId?: string
  categoriaId: string
  categoriaManual: boolean
  nota?: string
  importacionId: string
}

export interface Categoria {
  /** Fecha ISO de su último cambio (para fusionar dispositivos: gana el más reciente). */
  modificado?: string
  id: string
  nombre: string
  tipo: 'gasto' | 'ingreso' | 'ambos'
  color: string
  orden: number
}

export interface ReglaCategoria {
  /** Fecha ISO de su último cambio (para fusionar dispositivos: gana el más reciente). */
  modificado?: string
  id: string
  campo: 'comercio' | 'concepto'
  contiene: string
  categoriaId: string
  creadaPorUsuario: boolean
}

export interface Persona {
  /** Fecha ISO de su último cambio (para fusionar dispositivos: gana el más reciente). */
  modificado?: string
  id: string
  nombre: string
  telefonos: string[]
  /** Nombres, apodos o textos que suelen aparecer en sus Bizum/transferencias. */
  aliasTexto: string[]
  origen: 'vcf' | 'manual'
}

export interface Deuda {
  /** Fecha ISO de su último cambio (para fusionar dispositivos: gana el más reciente). */
  modificado?: string
  id: string
  personaId: string
  direccion: 'me_debe' | 'le_debo'
  importe: number
  concepto: string
  fecha: string
  eliminada: boolean
  /** Deudas creadas juntas al repartir un gasto entre varias personas (misma cena, etc.). */
  grupoId?: string
}

export interface Pago {
  /** Fecha ISO de su último cambio (para fusionar dispositivos: gana el más reciente). */
  modificado?: string
  id: string
  personaId: string
  movimientoId?: string
  /** Deuda concreta que paga, si se asignó desde una coincidencia (no cambia el saldo). */
  deudaId?: string
  /** Ajuste de céntimos al asignar este movimiento (Bizum de 5,00 por una deuda de 4,95). */
  redondeoDe?: string
  importe: number // positivo = la persona me paga, negativo = yo le pago
  fecha: string
  manual: boolean
}

export interface Importacion {
  /** Fecha ISO de su último cambio (para fusionar dispositivos: gana el más reciente). */
  modificado?: string
  id: string
  fecha: string
  nombreArchivo: string
  periodoDesde: string
  periodoHasta: string
  saldoInicial: number
  saldoFinal: number
  filasLeidas: number
  filasNuevas: number
  filasDuplicadas: number
}

export interface Ajustes {
  /** Fecha ISO de su último cambio (para fusionar dispositivos: gana el más reciente). */
  modificado?: string
  /** Cómo aparece el usuario en los textos de Bizum; nunca se toma como contraparte. */
  miNombre: string[]
  /** Minutos de inactividad (o en segundo plano) antes de bloquear. */
  minutosBloqueo: number
}

/** Todo el estado de la app: se guarda como un único blob cifrado (§5.2). */
export interface EstadoApp {
  version: 1
  ajustes: Ajustes
  movimientos: Movimiento[]
  categorias: Categoria[]
  reglas: ReglaCategoria[]
  personas: Persona[]
  deudas: Deuda[]
  pagos: Pago[]
  importaciones: Importacion[]
  /** Fecha ISO de la última copia de seguridad exportada. */
  ultimaCopia?: string
  /**
   * Movimientos por los que el emparejado ya no debe preguntar (respuesta «No»
   * o descartados de «Bizum enviados sin asignar»). Opcional: no existía antes de la fase 6.
   */
  descartados?: string[]
  /** Puestas al día ya aplicadas a estos datos (ver estado/migraciones.ts). */
  migraciones?: string[]
  /**
   * Elementos borrados: "coleccion:id" → fecha ISO del borrado. Al fusionar con otro
   * dispositivo evita que lo borrado aquí reaparezca (ver copias/fusion.ts).
   */
  borrados?: Record<string, string>
}

export const MINUTOS_BLOQUEO_POR_DEFECTO = 5

export function estadoInicial(): EstadoApp {
  return {
    version: 1,
    ajustes: { miNombre: [], minutosBloqueo: MINUTOS_BLOQUEO_POR_DEFECTO },
    movimientos: [],
    categorias: categoriasPorDefecto(),
    reglas: [],
    personas: [],
    deudas: [],
    pagos: [],
    importaciones: [],
    migraciones: ['categoria-deporte', 'paleta-v2'], // ya nace con las categorías y colores actuales
  }
}
