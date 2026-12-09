/** Driver sql.js (SQLite em WebAssembly, em memória). Usado no navegador e nos testes. */
import type { Database as SqlJsDatabase } from 'sql.js'

import type { Database, Row, SqlValue } from '../database'

export function wrapSqlJs(
  raw: SqlJsDatabase,
  onWrite: () => void = () => {},
  flush: () => Promise<void> = async () => {},
): Database {
  raw.exec('PRAGMA foreign_keys = ON')
  let depth = 0

  const db: Database = {
    async query<T extends Row = Row>(sql: string, params: readonly SqlValue[] = []): Promise<T[]> {
      const statement = raw.prepare(sql)
      try {
        statement.bind([...params])
        const rows: T[] = []
        while (statement.step()) {
          rows.push(statement.getAsObject() as T)
        }
        return rows
      } finally {
        statement.free()
      }
    },

    async run(sql, params = []) {
      raw.run(sql, [...params])
      if (depth === 0) onWrite()
    },

    async exec(sql) {
      raw.exec(sql)
      if (depth === 0) onWrite()
    },

    async transaction(work) {
      // Transações aninhadas viram SAVEPOINTs, para um serviço poder chamar outro.
      const savepoint = `sp${depth}`
      raw.exec(depth === 0 ? 'BEGIN' : `SAVEPOINT ${savepoint}`)
      depth++
      try {
        const result = await work()
        depth--
        raw.exec(depth === 0 ? 'COMMIT' : `RELEASE ${savepoint}`)
        if (depth === 0) onWrite()
        return result
      } catch (error) {
        depth--
        raw.exec(depth === 0 ? 'ROLLBACK' : `ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`)
        throw error
      }
    },

    flush,
  }
  return db
}
