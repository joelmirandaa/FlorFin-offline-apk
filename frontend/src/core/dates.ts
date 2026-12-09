/**
 * Datas como texto ISO, igual ao banco: dia 'YYYY-MM-DD' (LocalDate do Java) e mês 'YYYY-MM' (YearMonth).
 * Strings nesse formato comparam certo com < e >, então não há conversão para Date nas comparações.
 * As contas seguem as regras do java.time: somar meses ou anos ajusta para o último dia quando o dia não existe.
 */

export type LocalDate = string
export type YearMonth = string

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/
const MONTH_RE = /^(\d{4})-(\d{2})$/

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0')
}

export function makeDate(year: number, month: number, day: number): LocalDate {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`
}

function parts(date: LocalDate): [number, number, number] {
  const match = DATE_RE.exec(date)
  if (!match) throw new Error(`Data inválida: ${date}`)
  return [Number(match[1]), Number(match[2]), Number(match[3])]
}

function monthParts(month: YearMonth): [number, number] {
  const match = MONTH_RE.exec(month)
  if (!match) throw new Error(`Mês inválido: ${month}`)
  return [Number(match[1]), Number(match[2])]
}

export function isLeapYear(year: number): boolean {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0
}

export function daysInMonth(year: number, month: number): number {
  return [31, isLeapYear(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]
}

export function isValidDate(value: unknown): value is LocalDate {
  if (typeof value !== 'string') return false
  const match = DATE_RE.exec(value)
  if (!match) return false
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])]
  return month >= 1 && month <= 12 && day >= 1 && day <= daysInMonth(year, month)
}

export function isValidMonth(value: unknown): value is YearMonth {
  if (typeof value !== 'string') return false
  const match = MONTH_RE.exec(value)
  return !!match && Number(match[2]) >= 1 && Number(match[2]) <= 12
}

/** Hoje no fuso do aparelho (o equivalente de LocalDate.now() no servidor). */
export function todayLocal(now: Date = new Date()): LocalDate {
  return makeDate(now.getFullYear(), now.getMonth() + 1, now.getDate())
}

export function addDays(date: LocalDate, days: number): LocalDate {
  const [year, month, day] = parts(date)
  const result = new Date(Date.UTC(year, month - 1, day + days))
  return makeDate(result.getUTCFullYear(), result.getUTCMonth() + 1, result.getUTCDate())
}

export function addWeeks(date: LocalDate, weeks: number): LocalDate {
  return addDays(date, weeks * 7)
}

/** Como LocalDate.plusMonths: 31/01 + 1 mês = 28/02 (ou 29 no bissexto). */
export function addMonths(date: LocalDate, months: number): LocalDate {
  const [year, month, day] = parts(date)
  const total = year * 12 + (month - 1) + months
  const newYear = Math.floor(total / 12)
  const newMonth = (total % 12) + 1
  return makeDate(newYear, newMonth, Math.min(day, daysInMonth(newYear, newMonth)))
}

export function addYears(date: LocalDate, years: number): LocalDate {
  return addMonths(date, years * 12)
}

export function maxDate(...dates: LocalDate[]): LocalDate {
  return dates.reduce((a, b) => (b > a ? b : a))
}

// ---------------------------------------------------------------- meses

export function monthOf(date: LocalDate): YearMonth {
  return date.slice(0, 7)
}

export function addMonthsToMonth(month: YearMonth, months: number): YearMonth {
  const [year, m] = monthParts(month)
  const total = year * 12 + (m - 1) + months
  return `${pad(Math.floor(total / 12), 4)}-${pad((total % 12) + 1)}`
}

export function lengthOfMonth(month: YearMonth): number {
  const [year, m] = monthParts(month)
  return daysInMonth(year, m)
}

export function atDay(month: YearMonth, day: number): LocalDate {
  const [year, m] = monthParts(month)
  return makeDate(year, m, day)
}

export function firstDay(month: YearMonth): LocalDate {
  return atDay(month, 1)
}

export function endOfMonth(month: YearMonth): LocalDate {
  return atDay(month, lengthOfMonth(month))
}
