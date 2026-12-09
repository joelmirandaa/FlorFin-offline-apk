/**
 * Arquivo de backup no aparelho. No Android, salva o JSON e abre o compartilhamento (Drive, WhatsApp, e-mail,
 * Arquivos...). No navegador, baixa o arquivo.
 */
import { Capacitor } from '@capacitor/core'
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem'
import { Share } from '@capacitor/share'

import { todayLocal } from '../core/dates'

export async function saveBackupFile(backup: unknown): Promise<void> {
  const name = `florfin-backup-${todayLocal()}.json`
  const json = JSON.stringify(backup)

  if (!Capacitor.isNativePlatform()) {
    const url = URL.createObjectURL(new Blob([json], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = name
    link.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
    return
  }

  const { uri } = await Filesystem.writeFile({ path: name, data: json, directory: Directory.Cache, encoding: Encoding.UTF8 })
  try {
    await Share.share({ title: 'Backup da FlorFin', dialogTitle: 'Guardar o backup em…', files: [uri] })
  } catch (error) {
    // Fechar a janela de compartilhamento sem escolher nada não é erro.
    if (!/cancel/i.test(String(error))) throw error
  }
}

/** Lê o arquivo escolhido pelo usuário. Devolve null se não for um JSON. */
export async function readBackupFile(file: File): Promise<unknown> {
  try {
    return JSON.parse(await file.text())
  } catch {
    return null
  }
}
