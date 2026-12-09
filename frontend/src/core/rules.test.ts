// Portado de card/InvoiceCycleTest.java e installment/InstallmentSplitTest.java.
import { describe, expect, it } from 'vitest'

import { addMonths, addYears } from './dates'
import { InvoiceCycle, occurrence, occurrences, splitInstallments } from './rules'

describe('ciclo da fatura', () => {
  const cycle = new InvoiceCycle(5, 12)

  it('compra antes do fechamento entra na fatura do mês', () => {
    expect(cycle.invoiceFor('2026-03-04')).toBe('2026-03')
  })

  it('compra no dia do fechamento entra na fatura seguinte', () => {
    expect(cycle.invoiceFor('2026-03-05')).toBe('2026-04')
  })

  it('compra em dezembro depois do fechamento vira o ano', () => {
    expect(cycle.invoiceFor('2026-12-20')).toBe('2027-01')
  })

  it('vencimento depois do fechamento fica no mesmo mês', () => {
    expect(cycle.dueDate('2026-03')).toBe('2026-03-12')
  })

  it('vencimento antes do fechamento fica no mês seguinte', () => {
    const other = new InvoiceCycle(28, 5)
    expect(other.closingDate('2026-03')).toBe('2026-03-28')
    expect(other.dueDate('2026-03')).toBe('2026-04-05')
  })

  it('dia inexistente vira o último dia do mês', () => {
    const endOfMonth = new InvoiceCycle(31, 10)
    expect(endOfMonth.closingDate('2026-02')).toBe('2026-02-28')
    expect(endOfMonth.invoiceFor('2026-02-27')).toBe('2026-02')
    expect(endOfMonth.invoiceFor('2026-02-28')).toBe('2026-03')
  })
})

describe('divisão das parcelas', () => {
  it('a diferença de centavos vai para a última parcela', () => {
    expect(splitInstallments(10000, 3)).toEqual([3333, 3333, 3334])
  })

  it('a soma das parcelas é o total', () => {
    expect(splitInstallments(199999, 7).reduce((a, b) => a + b, 0)).toBe(199999)
  })
})

describe('datas e recorrências (regras do java.time)', () => {
  it('somar meses ajusta para o último dia do mês', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28')
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29')
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15')
    expect(addYears('2028-02-29', 1)).toBe('2029-02-28')
  })

  it('ocorrências partem sempre da primeira data', () => {
    expect(occurrence('MENSAL', '2026-01-31', 1)).toBe('2026-02-28')
    expect(occurrence('MENSAL', '2026-01-31', 2)).toBe('2026-03-31')
    expect(occurrence('QUINZENAL', '2026-03-01', 2)).toBe('2026-03-29')
    expect(occurrence('SEMANAL', '2026-12-28', 1)).toBe('2027-01-04')
  })

  it('quantidade de ocorrências no horizonte de 12 meses', () => {
    expect(occurrences('UNICA')).toBe(1)
    expect(occurrences('MENSAL')).toBe(12)
    expect(occurrences('SEMANAL')).toBe(52)
    expect(occurrences('QUINZENAL')).toBe(26)
    expect(occurrences('ANUAL')).toBe(3)
  })
})
