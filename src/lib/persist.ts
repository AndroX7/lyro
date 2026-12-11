import type { CustomFont, Doc } from '../types'
import type { StoredAsset, StoredDeck } from './projectFile'

/** Tiny IndexedDB key/value wrapper: images and fonts are too big for localStorage. */

const DB = 'lyro'
const STORE = 'kv'
const KEY = 'autosave'

/** v1: one overlay; v2: a deck of slides with transitions */
export type AutosaveData = {
  version: 1
  doc: Doc
  background: { blob: Blob; name: string } | null
  fonts: CustomFont[]
  assets?: StoredAsset[]
  savedAt: number
} | {
  version: 2
  deck: StoredDeck
  fonts: CustomFont[]
  assets: StoredAsset[]
  savedAt: number
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE)
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await openDb()
  try {
    return await new Promise<T>((resolve, reject) => {
      const t = db.transaction(STORE, mode)
      const req = fn(t.objectStore(STORE))
      t.oncomplete = () => resolve(req.result)
      t.onerror = () => reject(t.error)
      t.onabort = () => reject(t.error)
    })
  } finally {
    db.close()
  }
}

export const readAutosave = () => tx<AutosaveData | undefined>('readonly', s => s.get(KEY))
export const writeAutosave = (d: AutosaveData) => tx('readwrite', s => s.put(d, KEY))
export const clearAutosave = () => tx('readwrite', s => s.delete(KEY))

/* ---------- prefixed records (templates…) in the same store ---------- */

const range = (prefix: string) => IDBKeyRange.bound(prefix, prefix + '￿')

export const getAllWithPrefix = <T>(prefix: string) => tx<T[]>('readonly', s => s.getAll(range(prefix)))
export const getRecord = <T>(key: string) => tx<T | undefined>('readonly', s => s.get(key))
export const putRecord = (key: string, value: unknown) => tx('readwrite', s => s.put(value, key))
export const deleteRecord = (key: string) => tx('readwrite', s => s.delete(key))
