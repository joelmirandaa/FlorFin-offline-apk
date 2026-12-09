/** Driver do APK: arquivo SQLite nativo no Android, via @capacitor-community/sqlite. */
import { CapacitorSQLite, SQLiteConnection, type SQLiteDBConnection } from '@capacitor-community/sqlite'

import type { Database, Row } from '../database'

export async function openNativeDatabase(name: string): Promise<Database> {
  const sqlite = new SQLiteConnection(CapacitorSQLite)
  await sqlite.checkConnectionsConsistency()
  const existing = (await sqlite.isConnection(name, false)).result
  const conn: SQLiteDBConnection = existing
    ? await sqlite.retrieveConnection(name, false)
    : await sqlite.createConnection(name, false, 'no-encryption', 1, false)
  await conn.open()
  await conn.execute('PRAGMA foreign_keys = ON', false)

  let depth = 0
  // Fora de uma transação nossa, cada comando é gravado sozinho; dentro dela, o plugin não abre outra.
  const autoCommit = () => depth === 0

  return {
    async query<T extends Row = Row>(sql: string, params: readonly unknown[] = []) {
      const result = await conn.query(sql, [...params])
      return (result.values ?? []) as T[]
    },

    async run(sql, params = []) {
      await conn.run(sql, [...params], autoCommit())
    },

    async exec(sql) {
      await conn.execute(sql, autoCommit())
    },

    async transaction(work) {
      const savepoint = `sp${depth}`
      await conn.execute(depth === 0 ? 'BEGIN TRANSACTION' : `SAVEPOINT ${savepoint}`, false)
      depth++
      try {
        const result = await work()
        depth--
        await conn.execute(depth === 0 ? 'COMMIT TRANSACTION' : `RELEASE ${savepoint}`, false)
        return result
      } catch (error) {
        depth--
        await conn.execute(depth === 0 ? 'ROLLBACK TRANSACTION' : `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`, false)
        throw error
      }
    },

    // O plugin grava direto no arquivo do SQLite: não há nada pendente.
    async flush() {},
  }
}
