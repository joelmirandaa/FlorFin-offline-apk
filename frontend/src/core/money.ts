/**
 * Dinheiro em centavos inteiros (o Java usava BigDecimal com 2 casas). Todo cálculo é feito em centavos;
 * a conversão para reais acontece só na borda (o JSON da API local continua em reais, como antes).
 */

export type Cents = number

/** Converte reais (como vêm do formulário) para centavos. Devolve null se não for um valor com até 2 casas. */
export function toCents(reais: unknown): Cents | null {
  const value = typeof reais === 'string' && reais.trim() !== '' ? Number(reais) : reais
  if (typeof value !== 'number' || !Number.isFinite(value)) return null
  const cents = Math.round(value * 100)
  if (Math.abs(value * 100 - cents) > 1e-6) return null
  return cents
}

export function fromCents(cents: Cents): number {
  return cents / 100
}

/** Até 12 dígitos inteiros e 2 decimais, como o @Digits(integer = 12, fraction = 2) da versão web. */
export function hasValidDigits(cents: Cents): boolean {
  return Math.abs(cents) < 1e14
}
