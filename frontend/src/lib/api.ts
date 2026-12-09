/**
 * Cliente da API. Na versão offline não há servidor: cada chamada vai para a API local (src/core/localApi.ts), que
 * lê e grava no SQLite do aparelho e responde com o mesmo JSON que o backend respondia. As telas não mudam.
 */
import { LocalApiError } from '../core/errors'
import { createLocalApi, type LocalApi } from '../core/localApi'
import { getDatabase } from '../db/database'

export class ApiError extends Error {
  readonly status: number
  readonly fields: Record<string, string>

  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.fields = fields
  }
}

let handler: Promise<LocalApi> | null = null

function localApi(): Promise<LocalApi> {
  handler ??= getDatabase()
    .then((db) => createLocalApi(db))
    .catch((error: unknown) => {
      handler = null
      throw error
    })
  return handler
}

export async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  let handle: LocalApi
  try {
    handle = await localApi()
  } catch (error) {
    console.error('Não foi possível abrir o banco de dados', error)
    throw new ApiError(0, 'Não conseguimos abrir os dados do aplicativo. Feche e abra o app de novo.')
  }
  try {
    const result = await handle(method, path, body)
    // Passa pelo JSON como uma resposta de rede: as telas recebem uma cópia, sem campos vazios.
    return (result === undefined ? undefined : JSON.parse(JSON.stringify(result))) as T
  } catch (error) {
    if (error instanceof LocalApiError) {
      throw new ApiError(error.status, error.message, error.fields)
    }
    throw new ApiError(500, 'Algo deu errado. Tente de novo em instantes.')
  }
}

/** Espera os dados serem gravados de vez. Use antes de recarregar a página. */
export async function flushData(): Promise<void> {
  await (await getDatabase()).flush()
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body ?? {}),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  patch: <T>(path: string, body: unknown) => request<T>('PATCH', path, body),
  delete: <T>(path: string, body?: unknown) => request<T>('DELETE', path, body),
}
