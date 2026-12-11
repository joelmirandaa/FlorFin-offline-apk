import { AlertCircle, AlertTriangle, CheckCircle2, Info, Loader2, RotateCcw } from 'lucide-react'
import {
  useId,
  type ButtonHTMLAttributes,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
} from 'react'

import { money } from '../lib/format'
import { usePrefs } from '../lib/prefs'

function cx(...classes: (string | false | null | undefined)[]): string {
  return classes.filter(Boolean).join(' ')
}

export { cx }

// ------------------------------------------------------------------ botões

type Variant = 'primary' | 'secondary' | 'tertiary' | 'danger'
type Size = 'compact' | 'default' | 'large'

interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant
  size?: Size
  loading?: boolean
  loadingText?: string
  icon?: ReactNode
  full?: boolean
}

const variantClass: Record<Variant, string> = {
  primary:
    'bg-brand text-on-brand hover:bg-brand-hover hover:-translate-y-px hover:shadow-raised disabled:bg-disabled-bg disabled:text-disabled-ink',
  secondary:
    'border-[1.5px] border-accent text-accent bg-transparent hover:bg-hover disabled:border-line disabled:text-disabled-ink',
  tertiary: 'text-accent hover:underline underline-offset-4 disabled:text-disabled-ink px-2',
  danger: 'bg-danger text-white hover:opacity-90 disabled:bg-disabled-bg disabled:text-disabled-ink',
}

const sizeClass: Record<Size, string> = {
  compact: 'h-10 px-4 text-sm',
  default: 'h-12 px-5',
  large: 'h-14 px-6 text-lg',
}

export function Button({
  variant = 'primary',
  size = 'default',
  loading = false,
  loadingText,
  icon,
  full,
  className,
  children,
  disabled,
  type = 'button',
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      disabled={disabled || loading}
      aria-busy={loading || undefined}
      className={cx(
        'inline-flex items-center justify-center gap-2 rounded-botao font-semibold whitespace-nowrap',
        'transition duration-150 ease-organic disabled:cursor-not-allowed disabled:shadow-none disabled:translate-y-0',
        variantClass[variant],
        sizeClass[size],
        full && 'w-full',
        className,
      )}
      {...rest}
    >
      {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : icon}
      {loading && loadingText ? loadingText : children}
    </button>
  )
}

interface IconButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  label: string
  children: ReactNode
}

export function IconButton({ label, children, className, type = 'button', ...rest }: IconButtonProps) {
  return (
    <button
      type={type}
      aria-label={label}
      title={label}
      className={cx(
        'inline-flex size-11 items-center justify-center rounded-botao text-ink-2 transition hover:bg-hover hover:text-ink',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  )
}

// ------------------------------------------------------------------ campos

interface FieldProps {
  label: string
  error?: string
  help?: ReactNode
  optional?: boolean
  children: (id: string, describedBy: string | undefined) => ReactNode
}

export function Field({ label, error, help, optional, children }: FieldProps) {
  const id = useId()
  const helpId = help ? `${id}-ajuda` : undefined
  const errorId = error ? `${id}-erro` : undefined
  const describedBy = [errorId, helpId].filter(Boolean).join(' ') || undefined
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink">
        {label}
        {optional && <span className="font-normal text-ink-2"> (opcional)</span>}
      </label>
      {children(id, describedBy)}
      {error && (
        <p id={errorId} className="flex items-center gap-1.5 text-sm text-danger">
          <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
          {error}
        </p>
      )}
      {help && !error && (
        <p id={helpId} className="text-sm text-ink-2">
          {help}
        </p>
      )}
    </div>
  )
}

const inputBase =
  'h-12 w-full rounded-campo border-[1.5px] border-line bg-surface px-3.5 text-ink placeholder:text-ink-2/70 ' +
  'transition focus:border-brand focus:outline-none focus:ring-[3px] focus:ring-laranja/25 ' +
  'aria-[invalid=true]:border-danger disabled:bg-disabled-bg disabled:text-disabled-ink'

export function Input({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={cx(inputBase, className)} {...rest} />
}

export function Select({ className, children, ...rest }: SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <select className={cx(inputBase, 'appearance-auto pr-2', className)} {...rest}>
      {children}
    </select>
  )
}

export function MoneyInput({ className, ...rest }: InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div className="relative">
      <span className="pointer-events-none absolute top-1/2 left-3.5 -translate-y-1/2 text-ink-2">R$</span>
      <Input inputMode="decimal" autoComplete="off" className={cx('numeros pl-10', className)} {...rest} />
    </div>
  )
}

// ------------------------------------------------------------------ superfícies

export function Panel({
  children,
  className,
  as: Tag = 'section',
  ...rest
}: {
  children: ReactNode
  className?: string
  as?: 'section' | 'div' | 'article'
} & Record<string, unknown>) {
  return (
    <Tag className={cx('min-w-0 rounded-cartao border border-line bg-surface p-4 shadow-card md:p-6', className)} {...rest}>
      {children}
    </Tag>
  )
}

type Tone = 'success' | 'warning' | 'danger' | 'info'

const toneClass: Record<Tone, string> = {
  success: 'bg-success-bg border-success text-success',
  warning: 'bg-warning-bg border-warning text-warning',
  danger: 'bg-danger-bg border-danger text-danger',
  info: 'bg-info-bg border-info text-info',
}

const toneIcon: Record<Tone, ReactNode> = {
  success: <CheckCircle2 className="size-5 shrink-0" aria-hidden="true" />,
  warning: <AlertTriangle className="size-5 shrink-0" aria-hidden="true" />,
  danger: <AlertCircle className="size-5 shrink-0" aria-hidden="true" />,
  info: <Info className="size-5 shrink-0" aria-hidden="true" />,
}

export function Alert({ tone = 'info', children, action }: { tone?: Tone; children: ReactNode; action?: ReactNode }) {
  return (
    <div
      role={tone === 'danger' ? 'alert' : 'status'}
      className={cx('flex items-start gap-3 rounded-botao border-l-4 px-4 py-3', toneClass[tone])}
    >
      {toneIcon[tone]}
      <div className="flex-1 text-sm font-medium">{children}</div>
      {action}
    </div>
  )
}

export function ErrorState({ error, onRetry }: { error: unknown; onRetry: () => void }) {
  const message = error instanceof Error ? error.message : 'Não foi possível carregar.'
  return (
    <Alert
      tone="danger"
      action={
        <Button variant="tertiary" size="compact" icon={<RotateCcw className="size-4" />} onClick={onRetry}>
          Tentar de novo
        </Button>
      }
    >
      {message}
    </Alert>
  )
}

export function Skeleton({ className }: { className?: string }) {
  return <div aria-hidden="true" className={cx('skeleton rounded-botao', className)} />
}

/** Broto: ilustração dos estados vazios. */
/** Símbolo da marca (o mesmo do favicon) para os estados vazios. */
function EmptySymbol() {
  return (
    <span className="inline-flex size-24 items-center justify-center rounded-full bg-section">
      <img src="/brand/a-symbol.svg" alt="" aria-hidden="true" className="size-20" />
    </span>
  )
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string
  description?: string
  action?: ReactNode
}) {
  return (
    <div className="flex flex-col items-center gap-3 px-4 py-10 text-center">
      <EmptySymbol />
      <h3 className="text-lg font-semibold">{title}</h3>
      {description && <p className="max-w-sm text-ink-2">{description}</p>}
      {action && <div className="mt-2">{action}</div>}
    </div>
  )
}

// ------------------------------------------------------------------ valores

/** Valor monetário que respeita "ocultar valores". */
export function Money({
  value,
  kind,
  className,
}: {
  value: number
  kind?: 'RECEITA' | 'DESPESA'
  className?: string
}) {
  const { hideValues } = usePrefs()
  if (hideValues) {
    return (
      <span className={cx('numeros', className)} aria-label="valor oculto">
        R$ ••••
      </span>
    )
  }
  const text = kind ? (kind === 'RECEITA' ? '+ ' : '− ') + money(Math.abs(value)) : money(value)
  return (
    <span
      className={cx(
        'numeros whitespace-nowrap',
        kind === 'RECEITA' && 'text-success',
        kind === 'DESPESA' && 'text-danger',
        className,
      )}
    >
      {text}
    </span>
  )
}

export function Badge({ tone, children }: { tone: Tone | 'neutral' | 'brand'; children: ReactNode }) {
  const classes: Record<string, string> = {
    success: 'bg-success-bg text-success',
    warning: 'bg-warning-bg text-warning',
    danger: 'bg-danger-bg text-danger',
    info: 'bg-info-bg text-info',
    neutral: 'bg-section text-ink-2',
    brand: 'bg-selected text-accent',
  }
  return (
    <span className={cx('inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold', classes[tone])}>
      {children}
    </span>
  )
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string
  description?: ReactNode
  actions?: ReactNode
}) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-[26px] md:text-[32px]">{title}</h1>
        {description && <p className="mt-1 text-ink-2">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </header>
  )
}

export function Tabs<T extends string>({
  value,
  onChange,
  options,
  label,
}: {
  value: T
  onChange: (value: T) => void
  options: { value: T; label: string }[]
  label: string
}) {
  return (
    <div role="tablist" aria-label={label} className="flex gap-1 overflow-x-auto border-b border-line">
      {options.map((option) => {
        const active = option.value === value
        return (
          <button
            key={option.value}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(option.value)}
            className={cx(
              'relative px-4 py-3 text-sm whitespace-nowrap transition',
              active ? 'font-semibold text-ink' : 'font-medium text-ink-2 hover:text-ink',
            )}
          >
            {option.label}
            {active && <span className="gradiente-marca absolute inset-x-2 -bottom-px h-[3px] rounded-full" />}
          </button>
        )
      })}
    </div>
  )
}
