/**
 * Acesso ao banco SQLite local. O resto do app só conhece a interface `Database`; o driver muda conforme onde roda:
 * - no APK (Android): plugin @capacitor-community/sqlite, arquivo SQLite nativo no aparelho;
 * - no navegador (desenvolvimento com `npm run dev`): sql.js em WebAssembly, salvo no IndexedDB.
 */
import { Capacitor } from '@capacitor/core'

import { MIGRATIONS } from './schema'

export type SqlValue = string | number | null

export type Row = Record<string, SqlValue>

export interface Database {
  /** Executa um SELECT e devolve as linhas. */
  query<T extends Row = Row>(sql: string, params?: readonly SqlValue[]): Promise<T[]>
  /** Executa um INSERT, UPDATE ou DELETE. */
  run(sql: string, params?: readonly SqlValue[]): Promise<void>
  /** Executa vários comandos SQL sem parâmetros (usado nas migrações). */
  exec(sql: string): Promise<void>
  /** Roda `work` numa transação: tudo é gravado junto ou nada é gravado. */
  transaction<T>(work: () => Promise<T>): Promise<T>
  /** Espera as gravações pendentes chegarem ao armazenamento (no navegador, o IndexedDB). */
  flush(): Promise<void>
}

/** Aplica, em ordem, as migrações que o banco ainda não tem. Devolve a versão final. */
export async function migrate(db: Database): Promise<number> {
  // Tabela própria em vez de PRAGMA user_version, que o plugin do Android usa para o controle dele.
  await db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER NOT NULL)')
  const rows = await db.query<{ version: number }>('SELECT version FROM schema_version')
  if (rows.length === 0) {
    await db.run('INSERT INTO schema_version (version) VALUES (0)')
  }
  const current = rows[0]?.version ?? 0
  if (current > MIGRATIONS.length) {
    throw new Error(
      `O banco está na versão ${current}, mais nova que este app (${MIGRATIONS.length}). Atualize o aplicativo.`,
    )
  }
  for (let version = current + 1; version <= MIGRATIONS.length; version++) {
    await db.transaction(async () => {
      await db.exec(MIGRATIONS[version - 1])
      await db.run('UPDATE schema_version SET version = ?', [version])
    })
  }
  return MIGRATIONS.length
}

const DATABASE_NAME = 'florfin'

let opening: Promise<Database> | null = null

/** Abre (uma única vez) o banco do app já migrado. */
export function getDatabase(): Promise<Database> {
  opening ??= (async () => {
    const db = Capacitor.isNativePlatform()
      ? await (await import('./drivers/native')).openNativeDatabase(DATABASE_NAME)
      : await (await import('./drivers/browser')).openBrowserDatabase(DATABASE_NAME)
    await migrate(db)
    return db
  })().catch((error: unknown) => {
    opening = null
    throw error
  })
  return opening
}
