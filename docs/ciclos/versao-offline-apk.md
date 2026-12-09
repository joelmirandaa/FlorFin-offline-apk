# FlorFin — Versão Offline (APK)

**Tipo de documento:** Planejamento de migração\
**Projeto:** FlorFin Offline APK\
**Versão:** 1.0\
**Status:** Planejado (08/12/2026)\
**Origem:** cópia do repositório [FlorFin](https://github.com/joelmirandaa/FlorFin), que fica como versão principal e portfólio

> **Importante:** este arquivo descreve o planejamento da migração. Ele serve como referência para orientar a
> implementação e não significa que ela esteja concluída. Cada etapa deve ser confirmada pelo responsável pelo projeto.

## 1. Objetivo

A **FlorFin Offline APK** é uma cópia da FlorFin, com o mesmo design e as mesmas funcionalidades, feita para rodar
**sem o custo dos serviços** que a versão principal usa para ficar no ar: API no Railway/Render, banco no Supabase e
frontend no Cloudflare. Em vez de pagar por esses serviços, tudo fica dentro de um aplicativo Android instalável (APK),
inclusive o banco de dados, e funciona sem internet.

- **Versão principal ([FlorFin](https://github.com/joelmirandaa/FlorFin))**: continua publicada como referência e
  portfólio, mostrando a arquitetura completa (Java + PostgreSQL + nuvem). Não é mantida no ar para evitar o custo.
- **Esta versão (FlorFin Offline APK)**: é a que continua sendo desenvolvida e usada no dia a dia. O código é
  público, e cada pessoa instala o APK no próprio celular, com os dados guardados só no aparelho.

## 2. O que sai

| Hoje | Na versão offline |
|---|---|
| API em Java + Spring Boot (Render/Railway) | Removida. As regras vão para TypeScript, dentro do app |
| PostgreSQL no Supabase | SQLite no próprio celular |
| Frontend no Cloudflare Workers | Empacotado no APK pelo Capacitor |
| Cadastro, login, sessão, CSRF e recuperação de senha | Removidos. O app tem um único usuário: o dono do celular |
| RLS e separação de dados por usuário | Desnecessários |

## 3. Arquitetura

```
APK (Capacitor)
└── WebView com o app React + Vite (telas atuais)
    ├── src/lib/api.ts      → mesma interface `api`, agora chamando o serviço local
    ├── src/core/           → regras financeiras portadas do Java (Ledger, faturas, parcelas, recorrências)
    └── src/db/             → SQLite (@capacitor-community/sqlite) + migrações
```

- **Capacitor** empacota o build do Vite num projeto Android e gera o APK.
- **SQLite** via `@capacitor-community/sqlite`. No navegador (desenvolvimento) usa o modo web do plugin (sql.js +
  IndexedDB), então dá para testar sem celular.
- **Camada `api`:** hoje todas as telas chamam o objeto `api` de `frontend/src/lib/api.ts`, que faz `fetch('/api/...')`.
  A interface continua a mesma; só a implementação muda para funções locais. Hooks do React Query e telas ficam como
  estão.

## 4. Etapas

1. **Capacitor:** instalar `@capacitor/core`, `@capacitor/cli` e `@capacitor/android`, criar o projeto Android e
   gerar um APK de teste com as telas atuais.
2. **Banco SQLite:** converter as migrações `V1` a `V3` (PostgreSQL) para SQLite. Tirar RLS e a tabela de usuários e
   tokens; trocar `uuid`, `numeric` e `timestamptz` por tipos equivalentes (dinheiro guardado em centavos, `INTEGER`).
   Criar um controle de versão de esquema simples (`PRAGMA user_version`).
3. **Regras financeiras:** portar para TypeScript, nesta ordem, com testes:
   - `common/Money`, `YearMonths`
   - `card/InvoiceCycle` (ciclo e vencimento de fatura)
   - `installment/InstallmentService` (divisão de parcelas)
   - `transaction/TransactionService` (lançamentos, recorrências, status)
   - `account/AccountService`, `card/CardService`, `category/CategoryService`
   - `finance/Ledger` e `FinanceController` (painel, calendário, relatórios, saldo disponível)
4. **Testes:** portar `LedgerTest`, `InvoiceCycleTest`, `InstallmentSplitTest` e os cenários do `ApiIntegrationTest`
   para Vitest, garantindo os mesmos números da versão em Java.
5. **Trocar a camada `api`** pelo serviço local e remover login, cadastro, recuperação de senha e as telas de
   autenticação. O tutorial de primeiro acesso continua.
6. **Backup:** exportar e importar os dados num arquivo (JSON) pelo menu de perfil, usando o compartilhamento do
   Android. Sem isso, desinstalar o app ou perder o celular apaga os dados.
7. **Bloqueio opcional:** PIN ou biometria para abrir o app.
8. **Limpeza:** remover `backend/`, `docker-compose.yml`, `render.yaml`, `wrangler.jsonc`, `worker/` e o PWA; atualizar
   o README com o passo a passo do APK.

## 5. Como gerar o APK (após a migração)

Pré-requisitos: Node.js 22+, Android SDK (o do Android Studio serve) e JDK 21. O caminho do SDK vai em
`frontend/android/local.properties` (`sdk.dir=...`), que não é versionado.

```bash
cd frontend
npm install
npm run apk   # build sem PWA + cap sync + gradlew assembleDebug
# APK em frontend/android/app/build/outputs/apk/debug/app-debug.apk
```

Se o Java padrão da máquina for mais novo que o 21, rode com `JAVA_HOME` apontando para o JDK 21.

**Etapa 1 concluída (08/12/2026):** Capacitor 9 configurado (`frontend/capacitor.config.ts`, app id
`br.com.florfin.offline`), projeto Android em `frontend/android` e APK de debug gerando. As telas ainda chamam a API
antiga, então até a etapa 5 o app abre na tela de login sem conseguir falar com o servidor.

**Etapa 2 concluída (08/12/2026):** esquema SQLite em `frontend/src/db/schema.ts` (V1 a V3 da versão web numa única
migração, sem usuários, tokens e RLS; nome e tutorial na tabela `profile`; dinheiro em centavos; 18 categorias
padrão já criadas). A camada `frontend/src/db/database.ts` expõe `getDatabase()` com `query`, `run`, `exec` e
`transaction` (com savepoints), e escolhe o driver: `@capacitor-community/sqlite` no Android e sql.js + IndexedDB no
navegador. A versão do esquema fica na tabela `schema_version`. Testes em `npm test` (Vitest). O driver do navegador
foi testado de verdade (gravação e persistência ao recarregar); o driver do Android compila no APK, mas só roda de
fato quando as telas passarem a usar o banco.

Para distribuir fora do modo de teste, gerar um APK assinado (`assembleRelease`) com uma chave própria.

## 6. Riscos e decisões

- **Dados só no aparelho:** o backup manual (etapa 6) é obrigatório antes de usar com dados reais.
- **Ciclo 2 (Assistente Flor):** está nos planos desta versão, como assistente virtual de IA. A ligação com o WhatsApp
  precisa de algum serviço online para receber as mensagens, então antes de implementar será feito um teste de
  viabilidade (custo, onde roda e como os lançamentos chegam ao celular).
- **Open Finance (antigo Ciclo 3):** fica fora desta versão, porque depende de servidor e de integrações pagas.
- **Valores em centavos:** o Java usa `BigDecimal`; em TypeScript todo cálculo deve ser feito em centavos inteiros para
  evitar erro de arredondamento.
