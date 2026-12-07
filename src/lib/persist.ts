import type { CustomFont, Doc } from '../types'
import type { StoredAsset } from './projectFile'

/** Tiny IndexedDB key/value wrapper: images and fonts are too big for localStorage. */

const DB = 'lyro'
const STORE = 'kv'
const KEY = 'autosave'

export interface AutosaveData {
  version: 1
  doc: Doc
  background: { blob: Blob; name: string } | null
  fonts: CustomFont[]
  assets?: StoredAsset[]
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
