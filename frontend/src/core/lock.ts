/**
 * Bloqueio opcional do app (etapa 7): PIN de 4 a 8 números e, se o usuário quiser, a digital do celular.
 *
 * É uma tela de privacidade: impede que outra pessoa com o celular na mão abra a FlorFin. O PIN nunca é guardado,
 * só um hash PBKDF2 com sal. Depois de 5 erros seguidos o app pede uma espera, que dobra a cada novo erro.
 */
import type { Database } from '../db/database'
import { BusinessError, ValidationError } from './errors'

const ITERATIONS = 100_000
const FREE_ATTEMPTS = 5
const FIRST_WAIT_SECONDS = 30
const MAX_WAIT_SECONDS = 15 * 60

export interface LockState {
  enabled: boolean
  biometric: boolean
  /** Segundos até poder tentar de novo, quando há espera por erros seguidos. */
  retryAfterSeconds?: number
}

interface LockRow {
  pin_hash: string | null
  pin_salt: string | null
  biometric: number
  failed_attempts: number
  locked_until: number | null
}

function toBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
}

function fromBase64(text: string): Uint8Array<ArrayBuffer> {
  return Uint8Array.from(atob(text), (c) => c.charCodeAt(0))
}

async function hashPin(pin: string, salt: Uint8Array<ArrayBuffer>): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: ITERATIONS }, key, 256)
  return toBase64(new Uint8Array(bits))
}

/** Compara sem parar no primeiro caractere diferente. */
function sameText(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

function readPin(value: unknown, field: string): string {
  if (typeof value !== 'string' || !/^\d{4,8}$/.test(value)) {
    throw new ValidationError({ [field]: 'Use de 4 a 8 números.' })
  }
  return value
}

export class AppLock {
  private readonly db: Database
  private readonly now: () => number

  constructor(db: Database, now: () => number = Date.now) {
    this.db = db
    this.now = now
  }

  private async row(): Promise<LockRow> {
    const [row] = await this.db.query<LockRow & Record<string, number | string | null>>(
      'SELECT pin_hash, pin_salt, biometric, failed_attempts, locked_until FROM app_lock WHERE id = 1',
    )
    return row
  }

  private waitSeconds(row: LockRow): number {
    if (row.locked_until === null) return 0
    return Math.max(0, Math.ceil((row.locked_until - this.now()) / 1000))
  }

  async state(): Promise<LockState> {
    const row = await this.row()
    const wait = this.waitSeconds(row)
    return {
      enabled: row.pin_hash !== null,
      biometric: row.pin_hash !== null && row.biometric === 1,
      ...(wait > 0 ? { retryAfterSeconds: wait } : {}),
    }
  }

  /** Confere o PIN, contando os erros seguidos. Lança erro se estiver errado ou se ainda houver espera. */
  async verify(input: unknown): Promise<void> {
    const row = await this.row()
    if (row.pin_hash === null || row.pin_salt === null) throw new BusinessError('O bloqueio não está ligado.')
    const wait = this.waitSeconds(row)
    if (wait > 0) throw new BusinessError(`Muitas tentativas erradas. Tente de novo em ${formatWait(wait)}.`)

    const pin = typeof input === 'string' ? input : ''
    if (/^\d{4,8}$/.test(pin) && sameText(await hashPin(pin, fromBase64(row.pin_salt)), row.pin_hash)) {
      await this.db.run('UPDATE app_lock SET failed_attempts = 0, locked_until = NULL WHERE id = 1')
      return
    }

    const failed = row.failed_attempts + 1
    const seconds =
      failed < FREE_ATTEMPTS ? 0 : Math.min(MAX_WAIT_SECONDS, FIRST_WAIT_SECONDS * 2 ** (failed - FREE_ATTEMPTS))
    await this.db.run('UPDATE app_lock SET failed_attempts = ?, locked_until = ? WHERE id = 1', [
      failed,
      seconds > 0 ? this.now() + seconds * 1000 : null,
    ])
    throw new BusinessError(
      seconds > 0 ? `PIN incorreto. Tente de novo em ${formatWait(seconds)}.` : 'PIN incorreto.',
    )
  }

  /** Liga o bloqueio ou troca o PIN. Para trocar, exige o PIN atual. */
  async setPin(pinInput: unknown, currentInput: unknown): Promise<LockState> {
    const pin = readPin(pinInput, 'pin')
    if ((await this.state()).enabled) await this.verify(currentInput)
    const salt = crypto.getRandomValues(new Uint8Array(16))
    await this.db.run('UPDATE app_lock SET pin_hash = ?, pin_salt = ?, failed_attempts = 0, locked_until = NULL WHERE id = 1', [
      await hashPin(pin, salt),
      toBase64(salt),
    ])
    return this.state()
  }

  /** Desliga o bloqueio (e a digital). Exige o PIN. */
  async disable(currentInput: unknown): Promise<LockState> {
    await this.verify(currentInput)
    await this.db.run(
      'UPDATE app_lock SET pin_hash = NULL, pin_salt = NULL, biometric = 0, failed_attempts = 0, locked_until = NULL WHERE id = 1',
    )
    return this.state()
  }

  /** Liga ou desliga a digital. Só vale com o PIN ligado, que continua servindo de alternativa. */
  async setBiometric(enabled: unknown): Promise<LockState> {
    if (typeof enabled !== 'boolean') throw new ValidationError({ biometric: 'Escolha sim ou não.' })
    if (!(await this.state()).enabled) throw new BusinessError('Crie um PIN antes de usar a digital.')
    await this.db.run('UPDATE app_lock SET biometric = ? WHERE id = 1', [enabled ? 1 : 0])
    return this.state()
  }
}

function formatWait(seconds: number): string {
  if (seconds < 60) return `${seconds} segundos`
  const minutes = Math.ceil(seconds / 60)
  return minutes === 1 ? '1 minuto' : `${minutes} minutos`
}
