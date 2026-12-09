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

## 5. Como gerar o APK

Pré-requisitos: Node.js 22+, Android SDK (o do Android Studio serve) e JDK 21. O caminho do SDK vai em
`frontend/android/local.properties` (`sdk.dir=...`), que não é versionado.

```bash
cd frontend
npm install
npm run apk   # build + cap sync + gradlew assembleDebug
# APK em frontend/android/app/build/outputs/apk/debug/app-debug.apk
```

Se o Java padrão da máquina for mais novo que o 21, rode com `JAVA_HOME` apontando para o JDK 21.

**Etapa 1 concluída (08/12/2026):** Capacitor 9 configurado (`frontend/capacitor.config.ts`, app id
`br.com.florfin.offline`), projeto Android em `frontend/android` e APK de debug gerando. As telas ainda chamam a API
antiga, então até a etapa 5 o app abria na tela de login sem conseguir falar com o servidor.

**Etapa 2 concluída (08/12/2026):** esquema SQLite em `frontend/src/db/schema.ts` (V1 a V3 da versão web numa única
migração, sem usuários, tokens e RLS; nome e tutorial na tabela `profile`; dinheiro em centavos; 18 categorias
padrão já criadas). A camada `frontend/src/db/database.ts` expõe `getDatabase()` com `query`, `run`, `exec` e
`transaction` (com savepoints), e escolhe o driver: `@capacitor-community/sqlite` no Android e sql.js + IndexedDB no
navegador. A versão do esquema fica na tabela `schema_version`. Testes em `npm test` (Vitest). O driver do navegador
foi testado de verdade (gravação e persistência ao recarregar); o driver do Android compila no APK, mas só roda de
fato quando as telas passarem a usar o banco.

**Etapa 3 concluída (08/12/2026):** regras financeiras portadas para TypeScript em `frontend/src/core/`:
- `dates.ts`, `money.ts`, `rules.ts`: datas com as regras do `java.time`, dinheiro em centavos, ciclo da fatura,
  recorrências e divisão de parcelas;
- `ledger.ts`: o motor de cálculo (saldos, faturas, projeção, disponível para gastar, resumo do mês);
- `repository.ts` e `services.ts`: leitura e gravação no SQLite e as regras de contas, cartões, lançamentos,
  parcelamentos, categorias e perfil, com transações;
- `localApi.ts`: a "API local", que atende as mesmas rotas `/api/...` dos controllers Java, com as mesmas validações e
  mensagens, e devolve o mesmo JSON (em reais). Na etapa 5, `lib/api.ts` troca o `fetch` por ela.

Testes portados: `InvoiceCycleTest`, `InstallmentSplitTest`, `LedgerTest` e os fluxos do `ApiIntegrationTest` (exceto
login, CSRF e separação entre usuários, que não existem na versão offline), mais validações, calendário e relatórios.
Ainda não implementado: cadastro, login, troca de senha e exclusão de conta (saem ou mudam na etapa 5).

**Etapa 4 concluída (08/12/2026):** além dos testes portados, `frontend/src/core/services.test.ts` cobre o que a versão
web não testava: perfil, categorias, recebimento único e encerramento do recebimento regular, arquivar e excluir conta e
cartão, edição de lançamentos ("só esta" e "esta e as próximas", mover para o cartão e de volta), pagar com outro valor,
reabrir, filtros, parcelamentos na conta e no cartão, painel e troca da data de hoje. São 88 testes (89 com o de apagar os dados, da etapa 5); `npm run
test:coverage` mostra 93% das linhas de `src/core` e `src/db` cobertas. Ficam sem teste automático só os drivers do
navegador (testado à mão) e do Android (roda só no aparelho).

**Etapa 5 concluída (08/12/2026):** `frontend/src/lib/api.ts` não usa mais `fetch`: cada chamada vai para a API local,
e os erros dela viram o mesmo `ApiError` de antes, então as telas não mudaram. Saíram as telas e rotas de login,
cadastro e senha (`pages/Auth.tsx`) e o botão "Sair". No primeiro uso o app pede só o nome (`features/Welcome.tsx`) e
depois abre o tutorial. No perfil saíram o e-mail e a troca de senha, e "Excluir conta" virou "Apagar todos os dados"
(`DELETE /api/data`), que volta o app ao estado de recém-instalado. No navegador, cada gravação vai na hora para o
IndexedDB, e o banco tem `flush()` para esperar a gravação antes de recarregar. Testado no navegador: boas-vindas,
tutorial, conta, cartão, lançamentos, painel, todas as telas e apagar os dados. O APK foi instalado e funcionou
no celular.

**Etapa 6 concluída (08/12/2026):** backup em **Perfil → Backup**.
- **Gerar backup:** `GET /api/backup` (`frontend/src/core/backup.ts`) junta as linhas de todas as tabelas num JSON
  (`app`, `schemaVersion`, `exportedAt`, `data`). No Android o arquivo `florfin-backup-AAAA-MM-DD.json` é salvo no cache
  e abre o compartilhamento (`@capacitor/filesystem` e `@capacitor/share`), para guardar no Drive, e-mail ou WhatsApp.
  No navegador, o arquivo é baixado.
- **Restaurar backup:** escolhe o arquivo, confirma, e `POST /api/backup` troca todos os dados numa única transação.
  O arquivo é conferido antes (formato, tabelas, só colunas que existem e valores simples) e o banco confere o resto
  (chaves, referências, limites); se algo falhar, nada muda e aparece "Este arquivo não é um backup válido da
  FlorFin.". Backup de uma versão mais nova do app é recusado. Depois de restaurar, o app recarrega.
- Testes em `backup.test.ts` (exportar e restaurar noutro banco com tudo igual, arquivos inválidos, versão mais nova).
  Testado no navegador (gerar, arquivo inválido, restaurar). Falta testar o compartilhamento e a escolha do arquivo no
  celular.

**Ajustes de interface mobile (08/12/2026):**
- **Logo:** ícone do app e tela de abertura com a florzinha original (`public/brand/a-symbol.svg`, só sem a margem
  transparente) sobre o fundo creme; na abertura do tema escuro, fundo escuro. As imagens de origem ficam em
  `frontend/assets/`, geradas por `assets/gerar-fontes.mjs` e convertidas para o Android pelo `@capacitor/assets`
  (comando no topo do script). No celular, o cabeçalho mostra a flor com o nome FlorFin.
- **Barras do Android:** o app ocupa a tela toda e o Capacitor informa a altura das barras (`SystemBars.insetsHandling:
  'css'`). O CSS usa `--inset-top/bottom/left/right` (em `index.css`) no cabeçalho, na barra inferior, no menu "Mais",
  nos modais em tela cheia, nos avisos, no menu lateral e nas telas sem layout. Os ícones da barra de status seguem o
  tema do app. Testado no navegador com barras simuladas em 375×812, 320×568 e deitado (812×375).
- **Boas-vindas:** só "Vamos plantar sua primeira flor.", "Como podemos te chamar?", o campo Nome e o botão Continuar.

**Etapa 7 concluída (08/12/2026):** bloqueio opcional em **Perfil → Bloqueio do app**.
- **PIN** de 4 a 8 números. O banco guarda só um hash PBKDF2 (SHA-256, 100 mil iterações, sal aleatório), na tabela
  `app_lock` criada pela migração V2. Essa tabela fica fora do backup: restaurar noutro celular não traz o PIN.
- **Quando pede:** ao abrir o app e ao voltar depois de mais de 1 minuto fora (a folga evita trancar durante o
  compartilhamento do backup ou a escolha de arquivo). Ligar o PIN não tranca na hora, só na próxima abertura.
- **Erros seguidos:** depois de 5, espera de 30 segundos, que dobra a cada novo erro até 15 minutos (vale também depois
  de fechar o app).
- **Trocar ou desligar** exige o PIN atual. **Esqueci meu PIN:** a única saída é apagar os dados do aparelho e restaurar
  um backup, se houver. "Apagar todos os dados" também desliga o bloqueio.
- **Digital:** opcional, só com PIN ligado (o PIN continua como alternativa). Usa `@capgo/capacitor-native-biometric`
  e a permissão `USE_BIOMETRIC`, que não abre pedido para o usuário. Ao ligar, o app confirma a digital antes.
- É uma tela de privacidade: os dados do SQLite não são criptografados.
- Testes em `lock.test.ts` (PIN, espera, troca, digital, backup e migração de um banco V1 com dados). Testado no
  navegador: criar PIN, abrir trancado, PIN errado e certo, trancar ao voltar depois de 2 minutos (e não com 20 s) e
  "Esqueci meu PIN". Falta testar a digital no celular.

**Etapa 8 concluída (08/12/2026):** limpeza do que era da versão com servidor.
- Removidos: `backend/` (API Java/Spring), `docker-compose.yml`, `render.yaml`, `frontend/wrangler.jsonc`,
  `frontend/worker/`, `frontend/public/_headers`, o PWA (`vite-plugin-pwa`, manifesto e `public/icons/`) e o proxy
  `/api` do Vite. Continuam no histórico do git e no repositório principal da FlorFin.
- Os cabeçalhos de segurança (CSP e outros) eram do Cloudflare e saíram junto. No APK não foi colocada uma CSP: o app não
  carrega nada da internet, e o Capacitor injeta um script no HTML que uma CSP rígida bloquearia.
- README com o passo a passo do APK, do modo navegador e dos testes. Os guias de segurança e desempenho ganharam um aviso
  de que foram escritos para a versão web.
- Os comentários do código que citam o Java só indicam de onde cada regra foi portada.

Com isso o **Ciclo 1 da versão offline está concluído**.

Para distribuir fora do modo de teste, gerar um APK assinado (`assembleRelease`) com uma chave própria.

## 6. Riscos e decisões

- **Dados só no aparelho:** o backup manual (etapa 6) é obrigatório antes de usar com dados reais.
- **Ciclo 2 (Assistente Flor):** está nos planos desta versão, como assistente virtual de IA. A ligação com o WhatsApp
  precisa de algum serviço online para receber as mensagens, então antes de implementar será feito um teste de
  viabilidade (custo, onde roda e como os lançamentos chegam ao celular).
- **Open Finance (antigo Ciclo 3):** fica fora desta versão, porque depende de servidor e de integrações pagas.
- **Valores em centavos:** o Java usa `BigDecimal`; em TypeScript todo cálculo deve ser feito em centavos inteiros para
  evitar erro de arredondamento.
