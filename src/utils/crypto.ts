const PBKDF2_ITERATIONS = 250_000
const VERIFY_TOKEN = 'SPESE_PWA_VAULT_OK_V1'

export interface EncryptedEnvelope {
  version: 1
  encrypted: true
  kdf: 'PBKDF2-SHA256'
  iterations: number
  saltBase64: string
  ivBase64: string
  ciphertextBase64: string
}

function getSubtle(): SubtleCrypto {
  const subtle = globalThis.crypto?.subtle
  if (!subtle) {
    throw new Error(
      'Web Crypto API non disponibile in questo contesto (serve HTTPS o localhost).',
    )
  }
  return subtle
}

export function bytesToBase64(bytes: Uint8Array): string {
  let binary = ''
  const chunkSize = 0x8000
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize)
    binary += String.fromCharCode(...chunk)
  }
  return btoa(binary)
}

export function base64ToBytes(base64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(base64)
  const buf = new ArrayBuffer(binary.length)
  const bytes = new Uint8Array(buf)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  const buf = new ArrayBuffer(length)
  const arr = new Uint8Array(buf)
  globalThis.crypto.getRandomValues(arr)
  return arr
}

export async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations = PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  const subtle = getSubtle()
  const keyMaterial = await subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  )

  return subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

export async function encryptJsonWithKey(
  payload: unknown,
  key: CryptoKey,
): Promise<{ ivBase64: string; ciphertextBase64: string }> {
  const subtle = getSubtle()
  const iv = randomBytes(12)
  const encoded = new TextEncoder().encode(JSON.stringify(payload))
  const cipherBuffer = await subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    encoded,
  )
  return {
    ivBase64: bytesToBase64(iv),
    ciphertextBase64: bytesToBase64(new Uint8Array(cipherBuffer)),
  }
}

export async function decryptJsonWithKey<T>(
  ivBase64: string,
  ciphertextBase64: string,
  key: CryptoKey,
): Promise<T> {
  const subtle = getSubtle()
  const iv = base64ToBytes(ivBase64)
  const cipherBytes = base64ToBytes(ciphertextBase64)
  const plainBuffer = await subtle.decrypt(
    { name: 'AES-GCM', iv },
    key,
    cipherBytes,
  )
  const text = new TextDecoder().decode(plainBuffer)
  return JSON.parse(text) as T
}

export async function createVerifyBlob(
  key: CryptoKey,
): Promise<{ verifyIvBase64: string; verifyCiphertextBase64: string }> {
  const { ivBase64, ciphertextBase64 } = await encryptJsonWithKey(
    VERIFY_TOKEN,
    key,
  )
  return {
    verifyIvBase64: ivBase64,
    verifyCiphertextBase64: ciphertextBase64,
  }
}

export async function verifyKeyAgainstBlob(
  key: CryptoKey,
  verifyIvBase64: string,
  verifyCiphertextBase64: string,
): Promise<boolean> {
  try {
    const token = await decryptJsonWithKey<string>(
      verifyIvBase64,
      verifyCiphertextBase64,
      key,
    )
    return token === VERIFY_TOKEN
  } catch {
    return false
  }
}

export async function encryptWithPassphrase(
  payload: unknown,
  passphrase: string,
): Promise<EncryptedEnvelope> {
  const salt = randomBytes(16)
  const key = await deriveAesKey(passphrase, salt, PBKDF2_ITERATIONS)
  const { ivBase64, ciphertextBase64 } = await encryptJsonWithKey(payload, key)
  return {
    version: 1,
    encrypted: true,
    kdf: 'PBKDF2-SHA256',
    iterations: PBKDF2_ITERATIONS,
    saltBase64: bytesToBase64(salt),
    ivBase64,
    ciphertextBase64,
  }
}

export async function decryptWithPassphrase<T>(
  envelope: EncryptedEnvelope,
  passphrase: string,
): Promise<T> {
  const salt = base64ToBytes(envelope.saltBase64)
  const key = await deriveAesKey(
    passphrase,
    salt,
    envelope.iterations || PBKDF2_ITERATIONS,
  )
  try {
    return await decryptJsonWithKey<T>(
      envelope.ivBase64,
      envelope.ciphertextBase64,
      key,
    )
  } catch {
    throw new Error('Password errata o file di backup corrotto.')
  }
}
