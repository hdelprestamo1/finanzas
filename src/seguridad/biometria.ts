// Desbloqueo con Face ID / Touch ID / Windows Hello mediante passkeys (WebAuthn).
//
// WebAuthn por sí solo solo dice «es el usuario»; no da ningún secreto para descifrar.
// La extensión PRF sí: el autenticador devuelve 32 bytes que dependen de la passkey y de
// una «sal» nuestra, y SOLO después de pasar la biometría. Con ellos se cifra la clave de
// los datos. Todo ocurre en el dispositivo: no hay servidor (el reto es aleatorio y la
// firma no se comprueba porque no hace falta: lo que importa es el secreto PRF).

import { type Bytes, bytesAleatorios } from './cifrado'

export class BiometriaNoSoportada extends Error {
  constructor() {
    super('Este dispositivo no permite usar la biometría para cifrar')
    this.name = 'BiometriaNoSoportada'
  }
}

/** Nombre que entiende el usuario según su dispositivo. */
export function nombreBiometria(): string {
  const ua = navigator.userAgent
  if (/iPhone|iPad|iPod/.test(ua)) return 'Face ID'
  if (/Macintosh/.test(ua)) return 'Touch ID'
  if (/Windows/.test(ua)) return 'Windows Hello'
  return 'huella o reconocimiento facial'
}

/** ¿Hay un autenticador del propio dispositivo (Face ID, Windows Hello...)? */
export async function biometriaDisponible(): Promise<boolean> {
  try {
    return (
      typeof PublicKeyCredential !== 'undefined' &&
      (await PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable())
    )
  } catch {
    return false
  }
}

// La extensión PRF aún no está en los tipos de TypeScript.
interface ResultadosPrf {
  prf?: { enabled?: boolean; results?: { first?: ArrayBuffer } }
}

const primero = (r: ResultadosPrf): Bytes | null =>
  r.prf?.results?.first ? new Uint8Array(r.prf.results.first) : null

/** Crea la passkey de la app. Devuelve su id y, si el sistema ya lo da, el secreto PRF. */
export async function crearCredencial(salPrf: Bytes): Promise<{ id: Bytes; prf: Bytes | null }> {
  const credencial = (await navigator.credentials.create({
    publicKey: {
      rp: { name: 'Finanzas' },
      user: { id: bytesAleatorios(16), name: 'Finanzas', displayName: 'Finanzas (desbloqueo)' },
      challenge: bytesAleatorios(32),
      pubKeyCredParams: [
        { type: 'public-key', alg: -7 },
        { type: 'public-key', alg: -257 },
      ],
      authenticatorSelection: {
        authenticatorAttachment: 'platform',
        residentKey: 'preferred',
        userVerification: 'required',
      },
      attestation: 'none',
      extensions: { prf: { eval: { first: salPrf } } } as AuthenticationExtensionsClientInputs,
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null
  if (!credencial) throw new BiometriaNoSoportada()
  const resultados = credencial.getClientExtensionResults() as ResultadosPrf
  if (resultados.prf?.enabled === false) throw new BiometriaNoSoportada()
  return { id: new Uint8Array(credencial.rawId), prf: primero(resultados) }
}

/** Pide la biometría y devuelve el secreto PRF de la passkey. */
export async function evaluarPrf(id: Bytes, salPrf: Bytes): Promise<Bytes> {
  const credencial = (await navigator.credentials.get({
    publicKey: {
      challenge: bytesAleatorios(32),
      allowCredentials: [{ type: 'public-key', id }],
      userVerification: 'required',
      extensions: { prf: { eval: { first: salPrf } } } as AuthenticationExtensionsClientInputs,
      timeout: 60_000,
    },
  })) as PublicKeyCredential | null
  const prf = credencial && primero(credencial.getClientExtensionResults() as ResultadosPrf)
  if (!prf) throw new BiometriaNoSoportada()
  return prf
}

/** Clave para cifrar la clave de los datos, derivada del secreto PRF (HKDF-SHA256). */
export async function claveEnvoltura(prf: Bytes): Promise<CryptoKey> {
  const material = await crypto.subtle.importKey('raw', prf, 'HKDF', false, ['deriveKey'])
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new TextEncoder().encode('finanzas/biometria/sal'),
      info: new TextEncoder().encode('finanzas/biometria/v1'),
    },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
