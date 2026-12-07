// "Keep me signed in": the TeachAssist login and last marks, saved on this device only.
//
// Everything is encrypted (AES-GCM) with a key the browser generates as
// non-extractable: the key's bytes can't be read or exported, only used by this
// site on this device. The encrypted blob and the key both live in IndexedDB,
// so a copy of the stored data alone can't be decrypted elsewhere. Sign out deletes both.
import type { Course, Report } from './teachassist.ts'
import type { Notice } from './notifications.ts'

export interface SavedSession {
  username: string
  password: string
  report: Report | null
  /** Notification bell history (marks are private, so it's kept encrypted with the rest). */
  notices?: Notice[]
}

interface Sealed {
  iv: Uint8Array<ArrayBuffer>
  data: ArrayBuffer
}

/* ------------------------------------------------------- encryption */

export const newKey = () =>
  crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt'])

export async function seal(key: CryptoKey, value: unknown): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const data = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, new TextEncoder().encode(JSON.stringify(value)))
  return { iv, data }
}

export async function unseal<T>(key: CryptoKey, sealed: Sealed): Promise<T> {
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: sealed.iv }, key, sealed.data)
  return JSON.parse(new TextDecoder().decode(plain)) as T
}

/* -------------------------------------------------------- IndexedDB */

const DB = 'better-assist'
const STORE = 'session'

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open()
  try {
    return await new Promise<T | undefined>((resolve, reject) => {
      const tx = db.transaction(STORE, mode)
      const req = fn(tx.objectStore(STORE))
      tx.oncomplete = () => resolve(req ? req.result : undefined)
      tx.onerror = () => reject(tx.error)
      tx.onabort = () => reject(tx.error)
    })
  } finally {
    db.close()
  }
}

/* ----------------------------------------------------------- public */

export async function saveSession(session: SavedSession) {
  try {
    let key = await run<CryptoKey>('readonly', (s) => s.get('key'))
    if (!key) {
      key = await newKey()
      await run('readwrite', (s) => void s.put(key, 'key'))
    }
    const sealed = await seal(key, session)
    await run('readwrite', (s) => void s.put(sealed, 'login'))
  } catch {
    // Storage unavailable (e.g. private browsing): you just stay signed in until the page closes.
  }
}

export async function loadSession(): Promise<SavedSession | null> {
  try {
    const key = await run<CryptoKey>('readonly', (s) => s.get('key'))
    const sealed = await run<Sealed>('readonly', (s) => s.get('login'))
    if (!key || !sealed) return null
    return await unseal<SavedSession>(key, sealed)
  } catch {
    return null
  }
}

/** Sign out: forget the login. Saved marks history (below) is kept until you delete it. */
export async function clearSession() {
  try {
    await run('readwrite', (s) => void s.delete('login'))
  } catch {
    // Nothing saved.
  }
}

/* ---------------------------------------------------- saved marks history */
// Every course TeachAssist has shown you, kept so past years stay after TeachAssist
// stops listing them. Encrypted like the login, and stored per student (under a
// hash of the student number) so someone else signing in here never sees yours.

async function deviceKey() {
  let key = await run<CryptoKey>('readonly', (s) => s.get('key'))
  if (!key) {
    key = await newKey()
    await run('readwrite', (s) => void s.put(key, 'key'))
  }
  return key
}

async function historyId(username: string) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`better-assist:${username.trim()}`))
  return 'history:' + [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('')
}

export async function saveHistory(username: string, courses: Course[]) {
  try {
    const sealed = await seal(await deviceKey(), courses)
    const id = await historyId(username)
    await run('readwrite', (s) => void s.put(sealed, id))
  } catch {
    // Storage unavailable: history just isn't kept on this device.
  }
}

export async function loadHistory(username: string): Promise<Course[]> {
  try {
    const id = await historyId(username)
    const key = await run<CryptoKey>('readonly', (s) => s.get('key'))
    const sealed = await run<Sealed>('readonly', (s) => s.get(id))
    if (!key || !sealed) return []
    return await unseal<Course[]>(key, sealed)
  } catch {
    return []
  }
}

export async function deleteHistory(username: string) {
  try {
    const id = await historyId(username)
    await run('readwrite', (s) => void s.delete(id))
  } catch {
    // Nothing saved.
  }
}
