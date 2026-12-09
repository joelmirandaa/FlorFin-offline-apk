/** Driver do navegador (desenvolvimento): sql.js em memória, com uma cópia salva no IndexedDB após cada gravação. */
import initSqlJs from 'sql.js'
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url'

import type { Database } from '../database'
import { wrapSqlJs } from './sqljs'

const STORE = 'files'

function openStore(name: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(`${name}-sqlite`, 1)
    request.onupgradeneeded = () => request.result.createObjectStore(STORE)
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function load(store: IDBDatabase): Promise<Uint8Array | undefined> {
  return new Promise((resolve, reject) => {
    const request = store.transaction(STORE).objectStore(STORE).get('db')
    request.onsuccess = () => resolve(request.result as Uint8Array | undefined)
    request.onerror = () => reject(request.error)
  })
}

function save(store: IDBDatabase, bytes: Uint8Array): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = store.transaction(STORE, 'readwrite')
    tx.objectStore(STORE).put(bytes, 'db')
    tx.oncomplete = () => resolve()
    tx.onerror = () => reject(tx.error)
  })
}

export async function openBrowserDatabase(name: string): Promise<Database> {
  const [SQL, store] = await Promise.all([initSqlJs({ locateFile: () => wasmUrl }), openStore(name)])
  const raw = new SQL.Database(await load(store))

  // Salva na hora (sem esperar), uma gravação depois da outra: recarregar a página logo após uma mudança não a perde.
  let queue = Promise.resolve()
  const persist = () => {
    const bytes = raw.export()
    queue = queue.then(() => save(store, bytes)).catch((error: unknown) => console.error('Falha ao salvar no IndexedDB', error))
  }
  return wrapSqlJs(raw, persist, () => queue)
}
