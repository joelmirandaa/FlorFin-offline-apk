/**
 * Esquema SQLite da FlorFin Offline, convertido das migrações PostgreSQL V1 a V3 da versão web.
 *
 * Convenções (diferentes da versão web):
 * - Um único usuário: sem tabelas de usuários e tokens, sem user_id e sem RLS. O nome e o tutorial ficam em `profile`.
 * - Dinheiro em centavos inteiros (INTEGER): R$ 12,34 é guardado como 1234. Nada de ponto flutuante.
 * - Datas em TEXT no formato 'YYYY-MM-DD'; instantes em TEXT ISO-8601 (UTC).
 * - Ids em TEXT (UUID gerado no app). Booleanos em INTEGER 0/1.
 *
 * Cada item de MIGRATIONS é uma versão. Nunca altere uma versão já publicada: acrescente outra no fim.
 * A versão aplicada fica na tabela `schema_version` (ver `migrate` em database.ts).
 */

const DEFAULT_INCOME = ['Salário', 'Benefícios', 'Trabalhos extras', 'Vendas', 'Outras receitas']

const DEFAULT_EXPENSE = [
  'Alimentação',
  'Moradia',
  'Energia e água',
  'Internet e telefone',
  'Transporte',
  'Combustível',
  'Saúde',
  'Educação',
  'Lazer',
  'Assinaturas',
  'Compras',
  'Empréstimos',
  'Outras despesas',
]

export function seedCategories(): string {
  const rows = [
    ...DEFAULT_INCOME.map((name) => [name, 'RECEITA']),
    ...DEFAULT_EXPENSE.map((name) => [name, 'DESPESA']),
  ]
  // Ids fixos e previsíveis para as categorias padrão (o app gera UUIDs para as novas).
  const values = rows
    .map(([name, kind], index) => `('cat-padrao-${String(index + 1).padStart(2, '0')}', '${name}', '${kind}')`)
    .join(',\n    ')
  return `INSERT INTO categories (id, name, kind) VALUES\n    ${values};`
}

const V1 = `
CREATE TABLE profile (
    id                     INTEGER PRIMARY KEY CHECK (id = 1),
    name                   TEXT    NOT NULL DEFAULT '' CHECK (length(name) <= 120),
    tutorial_completed_at  TEXT,
    created_at             TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

INSERT INTO profile (id) VALUES (1);

CREATE TABLE categories (
    id    TEXT PRIMARY KEY,
    name  TEXT NOT NULL CHECK (length(name) BETWEEN 1 AND 60),
    kind  TEXT NOT NULL CHECK (kind IN ('RECEITA', 'DESPESA'))
);

CREATE TABLE accounts (
    id                  TEXT    PRIMARY KEY,
    name                TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    institution         TEXT    CHECK (institution IS NULL OR length(institution) <= 80),
    type                TEXT    NOT NULL CHECK (type IN ('CORRENTE', 'POUPANCA', 'DINHEIRO', 'OUTRA')),
    initial_balance     INTEGER NOT NULL,
    balance_date        TEXT    NOT NULL,
    archived            INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1)),
    income_description  TEXT    CHECK (income_description IS NULL OR length(income_description) <= 120),
    income_amount       INTEGER CHECK (income_amount IS NULL OR income_amount > 0),
    income_frequency    TEXT    CHECK (income_frequency IS NULL OR income_frequency IN ('SEMANAL', 'QUINZENAL', 'MENSAL')),
    income_first_date   TEXT,
    income_series_id    TEXT,
    CHECK (
        (income_amount IS NULL AND income_frequency IS NULL AND income_first_date IS NULL AND income_series_id IS NULL)
        OR (income_amount IS NOT NULL AND income_frequency IS NOT NULL AND income_first_date IS NOT NULL
            AND income_series_id IS NOT NULL)
    )
);

CREATE TABLE cards (
    id                  TEXT    PRIMARY KEY,
    name                TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 80),
    institution         TEXT    CHECK (institution IS NULL OR length(institution) <= 80),
    credit_limit        INTEGER NOT NULL,
    closing_day         INTEGER NOT NULL CHECK (closing_day BETWEEN 1 AND 31),
    due_day             INTEGER NOT NULL CHECK (due_day BETWEEN 1 AND 31),
    payment_account_id  TEXT    REFERENCES accounts (id) ON DELETE SET NULL,
    archived            INTEGER NOT NULL DEFAULT 0 CHECK (archived IN (0, 1))
);

CREATE TABLE installment_plans (
    id            TEXT    PRIMARY KEY,
    kind          TEXT    NOT NULL CHECK (kind IN ('RECEITA', 'DESPESA')),
    description   TEXT    NOT NULL CHECK (length(description) BETWEEN 1 AND 120),
    total_amount  INTEGER NOT NULL CHECK (total_amount > 0),
    installments  INTEGER NOT NULL CHECK (installments BETWEEN 2 AND 120),
    first_date    TEXT    NOT NULL,
    frequency     TEXT    NOT NULL CHECK (frequency IN ('SEMANAL', 'QUINZENAL', 'MENSAL', 'ANUAL')),
    account_id    TEXT    REFERENCES accounts (id) ON DELETE SET NULL,
    card_id       TEXT    REFERENCES cards (id) ON DELETE CASCADE,
    category_id   TEXT    REFERENCES categories (id) ON DELETE SET NULL,
    created_at    TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE transactions (
    id                   TEXT    PRIMARY KEY,
    kind                 TEXT    NOT NULL CHECK (kind IN ('RECEITA', 'DESPESA')),
    description          TEXT    NOT NULL CHECK (length(description) BETWEEN 1 AND 120),
    amount               INTEGER NOT NULL CHECK (amount > 0),
    due_date             TEXT    NOT NULL,
    status               TEXT    NOT NULL CHECK (status IN ('PENDENTE', 'CONCLUIDA')),
    settled_date         TEXT,
    frequency            TEXT    NOT NULL CHECK (frequency IN ('UNICA', 'SEMANAL', 'QUINZENAL', 'MENSAL', 'ANUAL')),
    series_id            TEXT,
    account_id           TEXT    REFERENCES accounts (id) ON DELETE SET NULL,
    card_id              TEXT    REFERENCES cards (id) ON DELETE CASCADE,
    invoice_month        TEXT,
    category_id          TEXT    REFERENCES categories (id) ON DELETE SET NULL,
    installment_plan_id  TEXT    REFERENCES installment_plans (id) ON DELETE CASCADE,
    installment_number   INTEGER,
    created_at           TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    CHECK (card_id IS NULL OR (kind = 'DESPESA' AND invoice_month IS NOT NULL)),
    CHECK (status = 'PENDENTE' OR settled_date IS NOT NULL)
);

CREATE INDEX ix_transactions_date ON transactions (due_date);
CREATE INDEX ix_transactions_series ON transactions (series_id);
CREATE INDEX ix_transactions_card_invoice ON transactions (card_id, invoice_month);
CREATE INDEX ix_transactions_plan ON transactions (installment_plan_id);

CREATE TABLE invoice_payments (
    id             TEXT    PRIMARY KEY,
    card_id        TEXT    NOT NULL REFERENCES cards (id) ON DELETE CASCADE,
    invoice_month  TEXT    NOT NULL,
    amount         INTEGER NOT NULL CHECK (amount > 0),
    paid_date      TEXT    NOT NULL,
    account_id     TEXT    REFERENCES accounts (id) ON DELETE SET NULL,
    UNIQUE (card_id, invoice_month)
);

${seedCategories()}
`

/**
 * V2: bloqueio do app (etapa 7). Fica numa tabela própria, fora do backup: é uma configuração deste aparelho, e
 * restaurar o backup noutro celular não deve trazer um PIN junto.
 */
const V2 = `
CREATE TABLE app_lock (
    id               INTEGER PRIMARY KEY CHECK (id = 1),
    pin_hash         TEXT,
    pin_salt         TEXT,
    biometric        INTEGER NOT NULL DEFAULT 0 CHECK (biometric IN (0, 1)),
    failed_attempts  INTEGER NOT NULL DEFAULT 0,
    locked_until     INTEGER,
    CHECK ((pin_hash IS NULL) = (pin_salt IS NULL))
);

INSERT INTO app_lock (id) VALUES (1);
`

/**
 * V3: parcelamento e compra parcelada no cartão viram uma coisa só, com a forma de pagamento ("onde foi feita a
 * compra"). Os parcelamentos já salvos ganham a forma a partir do que já tinham: no cartão, CARTAO; despesas fora do
 * cartão, OUTRO (o app não sabia se era boleto ou carnê); receitas ficam sem forma. Valores e parcelas não mudam.
 */
const V3 = `
ALTER TABLE installment_plans ADD COLUMN payment_method TEXT
    CHECK (payment_method IS NULL OR payment_method IN ('CARTAO', 'BOLETO', 'CARNE', 'DEBITO', 'OUTRO'));

UPDATE installment_plans
   SET payment_method = CASE WHEN card_id IS NOT NULL THEN 'CARTAO' WHEN kind = 'DESPESA' THEN 'OUTRO' ELSE NULL END;
`

/**
 * V4: assinaturas no cartão (Netflix, plano de celular). A assinatura gera uma compra por mês na fatura, só quando o
 * mês chega: o limite fica ocupado apenas pela cobrança do mês, nunca pelas futuras.
 * Meses em 'YYYY-MM'. `last_charged_month` é o último mês já lançado (nulo antes da primeira cobrança).
 */
const V4 = `
CREATE TABLE subscriptions (
    id                  TEXT    PRIMARY KEY,
    card_id             TEXT    NOT NULL REFERENCES cards (id) ON DELETE CASCADE,
    name                TEXT    NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
    amount              INTEGER NOT NULL CHECK (amount > 0),
    billing_day         INTEGER NOT NULL CHECK (billing_day BETWEEN 1 AND 31),
    category_id         TEXT    REFERENCES categories (id) ON DELETE SET NULL,
    status              TEXT    NOT NULL DEFAULT 'ATIVA' CHECK (status IN ('ATIVA', 'PAUSADA', 'CANCELADA')),
    first_month         TEXT    NOT NULL,
    last_charged_month  TEXT,
    created_at          TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    canceled_at         TEXT
);

ALTER TABLE transactions ADD COLUMN subscription_id TEXT REFERENCES subscriptions (id) ON DELETE SET NULL;

CREATE INDEX ix_transactions_subscription ON transactions (subscription_id);
`

export const MIGRATIONS: readonly string[] = [V1, V2, V3, V4]

export const SCHEMA_VERSION = MIGRATIONS.length
