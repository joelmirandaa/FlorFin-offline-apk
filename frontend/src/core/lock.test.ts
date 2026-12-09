/** Bloqueio do app: PIN, espera depois de erros seguidos, digital, e a migração V2 em bancos já existentes. */
import { createRequire } from 'node:module'

import initSqlJs from 'sql.js'
import { beforeEach, describe, expect, it } from 'vitest'

import { migrate } from '../db/database'
import { wrapSqlJs } from '../db/drivers/sqljs'
import { MIGRATIONS, SCHEMA_VERSION } from '../db/schema'
import { createTestApi, type TestApi } from './api.testutil'

let t: TestApi

beforeEach(async () => {
  t = await createTestApi('2026-12-08')
})

const verify = (pin: string) => t.send('POST', '/api/lock/verify', { pin })

describe('bloqueio', () => {
  it('começa desligado; ligar guarda só o hash do PIN', async () => {
    expect(await t.ok('GET', '/api/lock')).toEqual({ enabled: false, biometric: false })
    expect(await t.ok('PUT', '/api/lock/pin', { pin: '1234' })).toEqual({ enabled: true, biometric: false })
    const [row] = await t.query('SELECT pin_hash, pin_salt FROM app_lock')
    expect(row.pin_hash).not.toContain('1234')
    expect(row.pin_hash).toHaveLength(44)
    expect(row.pin_salt).toHaveLength(24)

    expect((await verify('1234')).status).toBe(204)
    expect(await verify('4321')).toEqual({ status: 422, body: { message: 'PIN incorreto.', fields: {} } })
  })

  it('valida o formato do PIN', async () => {
    for (const pin of ['123', '123456789', '12a4', 1234, undefined]) {
      const response = await t.send('PUT', '/api/lock/pin', { pin })
      expect(response.body.fields).toEqual({ pin: 'Use de 4 a 8 números.' })
    }
    expect((await t.ok('GET', '/api/lock')).enabled).toBe(false)
  })

  it('depois de 5 erros seguidos pede espera, que dobra; acertar zera a contagem', async () => {
    await t.ok('PUT', '/api/lock/pin', { pin: '2580' })
    for (let i = 0; i < 4; i++) expect((await verify('0000')).body.message).toBe('PIN incorreto.')
    expect((await verify('0000')).body.message).toBe('PIN incorreto. Tente de novo em 30 segundos.')
    expect((await t.ok('GET', '/api/lock')).retryAfterSeconds).toBe(30)
    // Durante a espera, nem o PIN certo entra.
    expect((await verify('2580')).body.message).toBe('Muitas tentativas erradas. Tente de novo em 30 segundos.')

    t.advanceClock(31)
    expect((await verify('0000')).body.message).toBe('PIN incorreto. Tente de novo em 1 minuto.')
    t.advanceClock(61)
    expect((await verify('0000')).body.message).toBe('PIN incorreto. Tente de novo em 2 minutos.')
    t.advanceClock(121)
    expect((await verify('2580')).status).toBe(204)
    expect(await t.ok('GET', '/api/lock')).toEqual({ enabled: true, biometric: false })
    expect((await verify('0000')).body.message).toBe('PIN incorreto.')
  })

  it('a espera não passa de 15 minutos', async () => {
    await t.ok('PUT', '/api/lock/pin', { pin: '2580' })
    for (let i = 0; i < 20; i++) {
      await verify('0000')
      t.advanceClock(15 * 60 + 1)
    }
    await verify('0000')
    expect((await t.ok('GET', '/api/lock')).retryAfterSeconds).toBe(15 * 60)
  })

  it('trocar e desligar exigem o PIN atual', async () => {
    await t.ok('PUT', '/api/lock/pin', { pin: '1111' })
    expect((await t.send('PUT', '/api/lock/pin', { pin: '2222', currentPin: '9999' })).body.message).toBe('PIN incorreto.')
    expect((await t.send('PUT', '/api/lock/pin', { pin: '2222' })).body.message).toBe('PIN incorreto.')
    await t.ok('PUT', '/api/lock/pin', { pin: '2222', currentPin: '1111' })
    expect((await verify('1111')).status).toBe(422)
    expect((await verify('2222')).status).toBe(204)

    expect((await t.send('DELETE', '/api/lock', { pin: '1111' })).status).toBe(422)
    expect(await t.ok('DELETE', '/api/lock', { pin: '2222' })).toEqual({ enabled: false, biometric: false })
    expect((await verify('2222')).body.message).toBe('O bloqueio não está ligado.')
  })

  it('a digital só liga com PIN e sai junto com ele', async () => {
    expect((await t.send('PATCH', '/api/lock', { biometric: true })).body.message).toBe('Crie um PIN antes de usar a digital.')
    await t.ok('PUT', '/api/lock/pin', { pin: '1234' })
    expect((await t.send('PATCH', '/api/lock', { biometric: 'sim' })).status).toBe(400)
    expect(await t.ok('PATCH', '/api/lock', { biometric: true })).toEqual({ enabled: true, biometric: true })
    await t.ok('DELETE', '/api/lock', { pin: '1234' })
    await t.ok('PUT', '/api/lock/pin', { pin: '1234' })
    expect((await t.ok('GET', '/api/lock')).biometric).toBe(false)
  })

  it('apagar todos os dados tira o bloqueio; o backup não leva nem traz o PIN', async () => {
    await t.ok('PUT', '/api/lock/pin', { pin: '1234' })
    const backup = JSON.parse(JSON.stringify(await t.ok('GET', '/api/backup')))
    expect(Object.keys(backup.data)).not.toContain('app_lock')

    const other = await createTestApi('2026-12-08')
    await other.ok('POST', '/api/backup', backup)
    expect((await other.ok('GET', '/api/lock')).enabled).toBe(false)

    await t.ok('DELETE', '/api/data')
    expect(await t.ok('GET', '/api/lock')).toEqual({ enabled: false, biometric: false })
  })
})

describe('migração V2', () => {
  it('um banco criado na versão anterior ganha o bloqueio sem perder dados', async () => {
    const require = createRequire(import.meta.url)
    const SQL = await initSqlJs({ locateFile: (file) => require.resolve(`sql.js/dist/${file}`) })
    const db = wrapSqlJs(new SQL.Database())
    // Banco como o do APK anterior: só a V1 aplicada, com dados.
    await db.exec('CREATE TABLE schema_version (version INTEGER NOT NULL)')
    await db.exec(MIGRATIONS[0])
    await db.run('INSERT INTO schema_version (version) VALUES (1)')
    await db.run("UPDATE profile SET name = 'Joel'")
    await db.run("INSERT INTO accounts (id, name, type, initial_balance, balance_date) VALUES ('a1', 'Nubank', 'CORRENTE', 150000, '2026-12-01')")

    expect(await migrate(db)).toBe(SCHEMA_VERSION)
    expect(await db.query('SELECT name FROM profile')).toEqual([{ name: 'Joel' }])
    expect(await db.query('SELECT name FROM accounts')).toEqual([{ name: 'Nubank' }])
    expect(await db.query('SELECT pin_hash, biometric FROM app_lock')).toEqual([{ pin_hash: null, biometric: 0 }])
  })
})
