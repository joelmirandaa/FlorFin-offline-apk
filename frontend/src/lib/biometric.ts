/** Digital (ou rosto) do celular para desbloquear o app. Só existe no Android; no navegador fica indisponível. */
import { Capacitor } from '@capacitor/core'
import { NativeBiometric } from '@capgo/capacitor-native-biometric'

export async function isBiometricAvailable(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false
  try {
    return (await NativeBiometric.isAvailable({ useFallback: false })).isAvailable
  } catch {
    return false
  }
}

/** Abre a janela de digital do sistema. Devolve true se a pessoa foi reconhecida. */
export async function verifyBiometric(subtitle = 'Use sua digital para abrir a FlorFin'): Promise<boolean> {
  try {
    await NativeBiometric.verifyIdentity({
      title: 'Desbloquear a FlorFin',
      subtitle,
      negativeButtonText: 'Usar PIN',
      maxAttempts: 5,
    })
    return true
  } catch {
    return false
  }
}
