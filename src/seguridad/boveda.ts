// "Bóveda": el estado completo de la app cifrado en IndexedDB (§5.2).
//
// Se guarda un único registro con:
//   - sal e iteraciones de PBKDF2 (no son secretos),
//   - un verificador cifrado (texto conocido) para detectar contraseña incorrecta,
//   - el estado de la app cifrado.
// La clave solo vive en memoria mientras la app está desbloqueada.

import { openDB, type IDBPDatabase } from 'idb'
import {
  type Bytes,
  type Cifrado,
  ErrorDescifrado,
  ITERACIONES_PBKDF2,
  aBase64,
  bytesAleatorios,
  cifrar,
  cifrarJSON,
  claveDesdeBits,
  deBase64,
  derivarBits,
  derivarClave,
  descifrar,
  descifrarJSON,
  generarSal,
} from './cifrado'
import type { EstadoApp } from '../estado/tipos'
import { BiometriaNoSoportada, claveEnvoltura, crearCredencial, evaluarPrf } from './biometria'

export const LONGITUD_MINIMA_CONTRASENA = 10

const NOMBRE_BD = 'finanzas'
const ALMACEN = 'boveda'
const CLAVE_REGISTRO = 'principal'

const CONTEXTO_VERIFICADOR = 'finanzas/verificador/v1'
const CONTEXTO_ESTADO = 'finanzas/estado/v1'
const TEXTO_VERIFICADOR = 'finanzas-ok'

interface RegistroBoveda {
  version: 1
  sal: Bytes
  iteraciones: number
  verificador: Cifrado
  estado: Cifrado
}

/** Lo necesario para guardar mientras la app está desbloqueada. Solo en memoria. */
export interface Sesion {
  readonly clave: CryptoKey
  readonly sal: Bytes
  readonly iteraciones: number
  readonly verificador: Cifrado
}

export class ContrasenaIncorrecta extends Error {
  constructor() {
    super('Contraseña incorrecta')
    this.name = 'ContrasenaIncorrecta'
  }
}

export class ContrasenaDemasiadoCorta extends Error {
  constructor() {
    super(`La contraseña debe tener al menos ${LONGITUD_MINIMA_CONTRASENA} caracteres`)
    this.name = 'ContrasenaDemasiadoCorta'
  }
}

let conexion: Promise<IDBPDatabase> | null = null

function bd(): Promise<IDBPDatabase> {
  conexion ??= openDB(NOMBRE_BD, 1, {
    upgrade(db) {
      db.createObjectStore(ALMACEN)
    },
  })
  return conexion
}

async function leerRegistro(): Promise<RegistroBoveda | undefined> {
  return (await bd()).get(ALMACEN, CLAVE_REGISTRO)
}

async function escribirRegistro(registro: RegistroBoveda): Promise<void> {
  await (await bd()).put(ALMACEN, registro, CLAVE_REGISTRO)
}

// Las escrituras se encadenan para que nunca se pisen (la última siempre gana).
let colaEscritura: Promise<unknown> = Promise.resolve()
function enCola<T>(tarea: () => Promise<T>): Promise<T> {
  const resultado = colaEscritura.then(tarea, tarea)
  colaEscritura = resultado.catch(() => undefined)
  return resultado
}

function comprobarLongitud(contrasena: string): void {
  if ([...contrasena].length < LONGITUD_MINIMA_CONTRASENA) throw new ContrasenaDemasiadoCorta()
}

async function nuevaSesion(contrasena: string, iteraciones: number): Promise<Sesion> {
  const sal = generarSal()
  const clave = await derivarClave(contrasena, sal, iteraciones)
  const verificador = await cifrarJSON(clave, TEXTO_VERIFICADOR, CONTEXTO_VERIFICADOR)
  return { clave, sal, iteraciones, verificador }
}

async function registroDe(sesion: Sesion, estado: EstadoApp): Promise<RegistroBoveda> {
  return {
    version: 1,
    sal: sesion.sal,
    iteraciones: sesion.iteraciones,
    verificador: sesion.verificador,
    estado: await cifrarJSON(sesion.clave, estado, CONTEXTO_ESTADO),
  }
}

/** Abre la sesión comprobando la contraseña contra un registro. */
async function abrirSesion(registro: RegistroBoveda, contrasena: string): Promise<Sesion> {
  return sesionConClave(registro, await derivarClave(contrasena, registro.sal, registro.iteraciones))
}

/** Comprueba una clave contra el verificador y abre la sesión. */
async function sesionConClave(registro: RegistroBoveda, clave: CryptoKey): Promise<Sesion> {
  try {
    const texto = await descifrarJSON<string>(clave, registro.verificador, CONTEXTO_VERIFICADOR)
    if (texto !== TEXTO_VERIFICADOR) throw new ContrasenaIncorrecta()
  } catch (e) {
    if (e instanceof ErrorDescifrado) throw new ContrasenaIncorrecta()
    throw e
  }
  return { clave, sal: registro.sal, iteraciones: registro.iteraciones, verificador: registro.verificador }
}

export async function existeBoveda(): Promise<boolean> {
  return (await leerRegistro()) !== undefined
}

export async function crearBoveda(
  contrasena: string,
  estado: EstadoApp,
  iteraciones: number = ITERACIONES_PBKDF2,
): Promise<Sesion> {
  comprobarLongitud(contrasena)
  if (await existeBoveda()) throw new Error('Ya existe una bóveda')
  const sesion = await nuevaSesion(contrasena, iteraciones)
  await enCola(async () => escribirRegistro(await registroDe(sesion, estado)))
  return sesion
}

export async function desbloquear(contrasena: string): Promise<{ sesion: Sesion; estado: EstadoApp }> {
  const registro = await leerRegistro()
  if (!registro) throw new Error('No hay datos guardados')
  const sesion = await abrirSesion(registro, contrasena)
  const estado = await descifrarJSON<EstadoApp>(sesion.clave, registro.estado, CONTEXTO_ESTADO)
  return { sesion, estado }
}

/** Vuelve a cifrar y guardar todo el estado (se llama tras cada cambio). */
export function guardarEstado(sesion: Sesion, estado: EstadoApp): Promise<void> {
  return enCola(async () => escribirRegistro(await registroDe(sesion, estado)))
}

/** Comprueba la contraseña actual y re-cifra todo con una sal y clave nuevas. */
export async function cambiarContrasena(
  actual: string,
  nueva: string,
  estado: EstadoApp,
  iteraciones: number = ITERACIONES_PBKDF2,
): Promise<Sesion> {
  comprobarLongitud(nueva)
  const registro = await leerRegistro()
  if (!registro) throw new Error('No hay datos guardados')
  await abrirSesion(registro, actual)
  const sesion = await nuevaSesion(nueva, iteraciones)
  // Un único put: o queda todo con la contraseña nueva o todo con la antigua.
  await enCola(async () => escribirRegistro(await registroDe(sesion, estado)))
  await desactivarBiometria() // guardaba la clave anterior: ya no sirve
  return sesion
}

/** Borra todos los datos de la app en este dispositivo. Irreversible. */
export function borrarTodo(): Promise<void> {
  return enCola(async () => (await bd()).clear(ALMACEN))
}

// --- Copias de seguridad y sincronización (§11) -------------------------------------
//
// Archivo .finanzas (texto JSON): el estado completo cifrado con la MISMA contraseña.
// Lleva su sal y su verificador para poder abrirlo en otro dispositivo. Solo la fecha
// y el tipo de dispositivo van sin cifrar.

const CONTEXTO_COPIA = 'finanzas/copia/v1'

export interface ArchivoCopia {
  formato: 'finanzas-copia'
  version: 1
  creado: string
  dispositivo: string
  sal: string
  iteraciones: number
  verificador: { iv: string; datos: string }
  datos: { iv: string; datos: string }
}

export class CopiaNoValida extends Error {
  constructor() {
    super('Este archivo no es una copia de Finanzas')
    this.name = 'CopiaNoValida'
  }
}

/** La copia se hizo con otra clave: hace falta la contraseña para abrirla. */
export class NecesitaContrasena extends Error {
  constructor() {
    super('Hace falta la contraseña de esta copia')
    this.name = 'NecesitaContrasena'
  }
}

const aTexto = (c: Cifrado) => ({ iv: aBase64(c.iv), datos: aBase64(c.datos) })
const deTexto = (c: { iv: string; datos: string }): Cifrado => ({ iv: deBase64(c.iv), datos: deBase64(c.datos) })

export async function cifrarCopia(
  sesion: Sesion,
  estado: EstadoApp,
  dispositivo: string,
  creado: string,
): Promise<string> {
  const archivo: ArchivoCopia = {
    formato: 'finanzas-copia',
    version: 1,
    creado,
    dispositivo,
    sal: aBase64(sesion.sal),
    iteraciones: sesion.iteraciones,
    verificador: aTexto(sesion.verificador),
    datos: aTexto(await cifrarJSON(sesion.clave, estado, CONTEXTO_COPIA)),
  }
  return JSON.stringify(archivo)
}

export function leerCopia(texto: string): ArchivoCopia {
  let a: Partial<ArchivoCopia>
  try {
    a = JSON.parse(texto) as Partial<ArchivoCopia>
  } catch {
    throw new CopiaNoValida()
  }
  if (
    a?.formato !== 'finanzas-copia' ||
    a.version !== 1 ||
    typeof a.sal !== 'string' ||
    typeof a.iteraciones !== 'number' ||
    !a.verificador?.iv ||
    !a.datos?.iv
  ) {
    throw new CopiaNoValida()
  }
  return a as ArchivoCopia
}

/** ¿La copia usa la misma clave que la sesión abierta? (entonces no hace falta contraseña) */
export function mismaClave(archivo: ArchivoCopia, sesion: Sesion): boolean {
  return archivo.sal === aBase64(sesion.sal) && archivo.iteraciones === sesion.iteraciones
}

/**
 * Descifra una copia. Con la misma clave que la sesión no necesita contraseña; si no,
 * lanza NecesitaContrasena (o ContrasenaIncorrecta si la que se da no sirve).
 */
export async function abrirCopia(
  archivo: ArchivoCopia,
  sesion: Sesion,
  contrasena?: string,
): Promise<EstadoApp> {
  let clave: CryptoKey
  if (mismaClave(archivo, sesion)) clave = sesion.clave
  else if (contrasena === undefined) throw new NecesitaContrasena()
  else {
    const registro = registroDeArchivo(archivo)
    clave = (await abrirSesion(registro, contrasena)).clave
  }
  try {
    return await descifrarJSON<EstadoApp>(clave, deTexto(archivo.datos), CONTEXTO_COPIA)
  } catch (e) {
    if (e instanceof ErrorDescifrado) throw new ContrasenaIncorrecta()
    throw e
  }
}

/**
 * Pasa los datos de este dispositivo a la clave de la copia (misma contraseña, otra sal),
 * para que a partir de ahora las copias de los dos dispositivos se abran sin contraseña.
 */
export async function adoptarClaveDeCopia(
  archivo: ArchivoCopia,
  contrasena: string,
  estado: EstadoApp,
): Promise<Sesion> {
  const sesion = await abrirSesion(registroDeArchivo(archivo), contrasena)
  await enCola(async () => escribirRegistro(await registroDe(sesion, estado)))
  await desactivarBiometria() // la clave ha cambiado
  return sesion
}

function registroDeArchivo(archivo: ArchivoCopia): RegistroBoveda {
  return {
    version: 1,
    sal: deBase64(archivo.sal),
    iteraciones: archivo.iteraciones,
    verificador: deTexto(archivo.verificador),
    estado: deTexto(archivo.datos),
  }
}

// --- Datos no secretos de la sincronización (carpeta elegida en el ordenador) --------

const CLAVE_CARPETA = 'carpeta-sincronizacion'

export async function guardarCarpeta(carpeta: unknown | null): Promise<void> {
  const db = await bd()
  if (carpeta === null) await db.delete(ALMACEN, CLAVE_CARPETA)
  else await db.put(ALMACEN, carpeta, CLAVE_CARPETA)
}

export async function leerCarpeta<T>(): Promise<T | undefined> {
  return (await bd()).get(ALMACEN, CLAVE_CARPETA) as Promise<T | undefined>
}

// Cuándo sincronizó ESTE dispositivo por última vez (móvil). No va en el estado de la app
// porque ese se fusiona: el móvil heredaría la fecha del ordenador.
const CLAVE_ULTIMA_SINCRONIZACION = 'ultima-sincronizacion'

export async function guardarUltimaSincronizacion(fecha: string): Promise<void> {
  await (await bd()).put(ALMACEN, fecha, CLAVE_ULTIMA_SINCRONIZACION)
}

export async function leerUltimaSincronizacion(): Promise<string | null> {
  return ((await (await bd()).get(ALMACEN, CLAVE_ULTIMA_SINCRONIZACION)) as string | undefined) ?? null
}

// --- Desbloqueo con Face ID / Windows Hello (ver biometria.ts) -------------------------
//
// Se guarda la clave de los datos (sus 256 bits) CIFRADA con una clave que solo se puede
// obtener pasando la biometría (secreto PRF de la passkey). La contraseña no se guarda.

const CLAVE_BIOMETRIA = 'biometria'
const CONTEXTO_BIOMETRIA = 'finanzas/biometria/v1'

interface RegistroBiometria {
  idCredencial: Bytes
  salPrf: Bytes
  /** Sal de la bóveda cuando se activó: si cambia (otra contraseña), deja de valer. */
  salBoveda: Bytes
  envuelto: Cifrado
}

const mismosBytes = (a: Bytes, b: Bytes) => a.length === b.length && a.every((x, i) => x === b[i])

/** ¿Está activado y sigue valiendo para la bóveda actual? */
export async function biometriaActivada(): Promise<boolean> {
  const [bio, registro] = await Promise.all([
    (await bd()).get(ALMACEN, CLAVE_BIOMETRIA) as Promise<RegistroBiometria | undefined>,
    leerRegistro(),
  ])
  return !!bio && !!registro && mismosBytes(bio.salBoveda, registro.sal)
}

/**
 * Activa el desbloqueo biométrico. Pide la contraseña (para obtener la clave en bruto)
 * y la biometría (una o dos veces, según el sistema).
 */
export async function activarBiometria(contrasena: string): Promise<void> {
  const registro = await leerRegistro()
  if (!registro) throw new Error('No hay datos guardados')
  const bits = await derivarBits(contrasena, registro.sal, registro.iteraciones)
  await sesionConClave(registro, await claveDesdeBits(bits)) // ¿contraseña correcta?

  const salPrf = bytesAleatorios(32)
  const { id, prf: alCrear } = await crearCredencial(salPrf)
  const prf = alCrear ?? (await evaluarPrf(id, salPrf))
  const envuelto = await cifrar(await claveEnvoltura(prf), bits, CONTEXTO_BIOMETRIA)
  const bio: RegistroBiometria = { idCredencial: id, salPrf, salBoveda: registro.sal, envuelto }
  await enCola(async () => (await bd()).put(ALMACEN, bio, CLAVE_BIOMETRIA))
}

/** Desbloquea con la biometría. Lanza si se cancela o si ya no vale (y entonces se desactiva). */
export async function desbloquearConBiometria(): Promise<{ sesion: Sesion; estado: EstadoApp }> {
  const bio = (await (await bd()).get(ALMACEN, CLAVE_BIOMETRIA)) as RegistroBiometria | undefined
  const registro = await leerRegistro()
  if (!bio || !registro) throw new BiometriaNoSoportada()
  if (!mismosBytes(bio.salBoveda, registro.sal)) {
    await desactivarBiometria()
    throw new BiometriaNoSoportada()
  }
  const prf = await evaluarPrf(bio.idCredencial, bio.salPrf)
  let bits: Bytes
  try {
    bits = await descifrar(await claveEnvoltura(prf), bio.envuelto, CONTEXTO_BIOMETRIA)
  } catch {
    throw new BiometriaNoSoportada()
  }
  const sesion = await sesionConClave(registro, await claveDesdeBits(bits))
  const estado = await descifrarJSON<EstadoApp>(sesion.clave, registro.estado, CONTEXTO_ESTADO)
  return { sesion, estado }
}

export async function desactivarBiometria(): Promise<void> {
  await (await bd()).delete(ALMACEN, CLAVE_BIOMETRIA)
}
