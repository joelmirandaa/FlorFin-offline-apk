import type { AccountType, DisplayStatus, Frequency, InvoiceStatus, PaymentMethod, Transaction } from './types'

/** Formas de pagamento de uma compra parcelada fora do cartão. */
export const paymentMethodLabel: Record<PaymentMethod, string> = {
  CARTAO: 'Cartão de crédito',
  BOLETO: 'Boleto',
  CARNE: 'Carnê',
  DEBITO: 'Pix ou débito em conta',
  OUTRO: 'Outra forma',
}

export const accountTypeLabel: Record<AccountType, string> = {
  CORRENTE: 'Conta bancária ou débito',
  POUPANCA: 'Poupança',
  DINHEIRO: 'Dinheiro em espécie',
  OUTRA: 'Outra',
}

export const frequencyLabel: Record<Frequency, string> = {
  UNICA: 'Não repete',
  SEMANAL: 'Toda semana',
  QUINZENAL: 'A cada 2 semanas',
  MENSAL: 'Todo mês',
  ANUAL: 'Todo ano',
}

export const statusLabel: Record<DisplayStatus, string> = {
  PREVISTA: 'Prevista',
  RECEBIDA: 'Recebida',
  PENDENTE: 'Pendente',
  PAGA: 'Paga',
  ATRASADA: 'Atrasada',
  NO_CARTAO: 'No cartão',
}

export const invoiceStatusLabel: Record<InvoiceStatus, string> = {
  ABERTA: 'Aberta',
  FECHADA: 'Fechada',
  PAGA: 'Paga',
  ATRASADA: 'Atrasada',
}

/** "todo dia 5", "toda sexta-feira", "a cada 2 semanas": como o recebimento regular se repete. */
export function incomeSchedule(frequency: Frequency, firstDate: string): string {
  const [y, m, d] = firstDate.split('-').map(Number)
  if (frequency === 'MENSAL') {
    return `todo dia ${d}`
  }
  if (frequency === 'SEMANAL') {
    const weekday = new Date(y, m - 1, d).toLocaleDateString('pt-BR', { weekday: 'long' })
    return weekday === 'sábado' || weekday === 'domingo' ? `todo ${weekday}` : `toda ${weekday}`
  }
  if (frequency === 'QUINZENAL') {
    return 'a cada 2 semanas'
  }
  return frequencyLabel[frequency].toLowerCase()
}

/** Ainda falta pagar ou receber. */
export function isPending(tx: Transaction): boolean {
  return tx.status === 'PENDENTE' || tx.status === 'PREVISTA' || tx.status === 'ATRASADA'
}

/** Já pago ou recebido: mexeu no saldo de uma conta. */
export function isDone(tx: Transaction): boolean {
  return tx.status === 'PAGA' || tx.status === 'RECEBIDA'
}
