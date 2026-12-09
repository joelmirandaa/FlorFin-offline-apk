/**
 * Regras de data que não dependem do banco: ciclo da fatura e ocorrências das recorrências.
 * Portado de card/InvoiceCycle.java e transaction/Frequency.java.
 */
import {
  addMonths,
  addMonthsToMonth,
  addWeeks,
  addYears,
  atDay,
  lengthOfMonth,
  type LocalDate,
  monthOf,
  type YearMonth,
} from './dates'
import type { Frequency } from './model'

/**
 * Ciclo da fatura de um cartão.
 * - A fatura é identificada pelo mês em que fecha.
 * - Compras antes do dia de fechamento entram na fatura do mesmo mês; no dia do fechamento ou depois, na do mês seguinte.
 * - Se o vencimento é depois do fechamento, vence no mesmo mês em que fecha; senão, no mês seguinte.
 * - Dias que não existem no mês (ex.: 31 em fevereiro) viram o último dia do mês.
 */
export class InvoiceCycle {
  readonly closingDay: number
  readonly dueDay: number

  constructor(closingDay: number, dueDay: number) {
    if (closingDay < 1 || closingDay > 31 || dueDay < 1 || dueDay > 31) {
      throw new Error('Dias de fechamento e vencimento devem estar entre 1 e 31')
    }
    this.closingDay = closingDay
    this.dueDay = dueDay
  }

  invoiceFor(purchaseDate: LocalDate): YearMonth {
    const month = monthOf(purchaseDate)
    return purchaseDate < this.closingDate(month) ? month : addMonthsToMonth(month, 1)
  }

  closingDate(invoice: YearMonth): LocalDate {
    return clamp(invoice, this.closingDay)
  }

  dueDate(invoice: YearMonth): LocalDate {
    const dueMonth = this.dueDay > this.closingDay ? invoice : addMonthsToMonth(invoice, 1)
    return clamp(dueMonth, this.dueDay)
  }
}

function clamp(month: YearMonth, day: number): LocalDate {
  return atDay(month, Math.min(day, lengthOfMonth(month)))
}

/** Data da ocorrência de número `index` (0 = a primeira), sempre calculada a partir da data original. */
export function occurrence(frequency: Frequency, first: LocalDate, index: number): LocalDate {
  switch (frequency) {
    case 'UNICA':
      return first
    case 'SEMANAL':
      return addWeeks(first, index)
    case 'QUINZENAL':
      return addWeeks(first, 2 * index)
    case 'MENSAL':
      return addMonths(first, index)
    case 'ANUAL':
      return addYears(first, index)
  }
}

/** Quantos meses à frente as recorrências são geradas (florfin.recurrence-horizon-months). */
export const RECURRENCE_HORIZON_MONTHS = 12

/** Quantas ocorrências uma recorrência gera: 12 meses à frente; anual gera 3 anos. */
export function occurrences(frequency: Frequency, horizonMonths = RECURRENCE_HORIZON_MONTHS): number {
  switch (frequency) {
    case 'UNICA':
      return 1
    case 'MENSAL':
      return horizonMonths
    case 'SEMANAL':
      return Math.floor((horizonMonths * 52) / 12)
    case 'QUINZENAL':
      return Math.floor((horizonMonths * 26) / 12)
    case 'ANUAL':
      return 3
  }
}

/**
 * Divide o total em parcelas iguais arredondadas para baixo; a diferença de centavos vai para a última,
 * para a soma ser exatamente o total.
 */
export function splitInstallments(totalCents: number, installments: number): number[] {
  const base = Math.floor(totalCents / installments)
  const last = totalCents - base * (installments - 1)
  return [...Array.from({ length: installments - 1 }, () => base), last]
}
