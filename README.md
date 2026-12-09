<p align="center">
  <img src="docs/marca/a-lockup.svg" alt="FlorFin" width="320">
</p>

<p align="center"><strong>O dinheiro que floresce.</strong></p>

<p align="center"><em>Versão Offline APK: tudo dentro do celular, sem servidor e sem internet.</em></p>

---

## Sobre

A **FlorFin** é uma aplicação de gestão financeira pessoal. O usuário registra suas receitas, despesas, contas, cartões e
parcelamentos, e a aplicação mostra a situação financeira atual e uma projeção dos próximos dias e meses: quanto ele
tem, quanto já está comprometido e quanto ainda pode gastar.

Esta é a **FlorFin Offline APK**: uma cópia da FlorFin com o mesmo design, feita para rodar **sem o custo dos
serviços** que a versão principal usa para ficar no ar (Railway/Render, Supabase e Cloudflare). Tudo fica dentro de um
aplicativo Android instalável: o banco de dados (SQLite) e as regras financeiras rodam no próprio aparelho, sem servidor
e sem internet.

> **Status:** migração em andamento. A versão principal, [FlorFin](https://github.com/joelmirandaa/FlorFin), continua
> como referência e portfólio. Esta versão é a que segue sendo desenvolvida e, por enquanto, é privada e usada só no meu
> celular. O plano completo está em [Versão Offline (APK)](docs/ciclos/versao-offline-apk.md). Até a migração
> terminar, o código abaixo ainda é o da versão web (Java + PostgreSQL).

### Como a versão offline vai funcionar

- **Capacitor** empacota o app React num APK Android.
- **SQLite** no celular substitui o PostgreSQL do Supabase.
- As **regras financeiras** (faturas, parcelamentos, recorrências e saldo disponível) saem do backend Java e passam para
  TypeScript, dentro do app, com os mesmos testes.
- **Sem login:** o app tem um único usuário, com bloqueio opcional por PIN ou biometria.
- **Backup** por exportação e importação de arquivo, já que os dados ficam só no aparelho.

## Roadmap

O projeto está dividido em ciclos. Cada ciclo só começa depois que o anterior for concluído e aprovado.

| Ciclo | Tema | O que entrega | Documento |
|---|---|---|---|
| Offline | Versão APK | App Android com SQLite local, sem servidor | [Versão Offline](docs/ciclos/versao-offline-apk.md) |
| 1 | Aplicação financeira (MVP) | Cadastro e login; receitas, despesas, contas, cartões e parcelamentos; dashboard, calendário financeiro, relatórios; uso no celular | [Ciclo 1](docs/ciclos/ciclo-1-mvp.md) · [regras financeiras](docs/ciclos/ciclo-1-regras-financeiras.md) |
| 2 | Assistente Flor | Assistente de IA no WhatsApp que transforma mensagens de texto ou áudio em lançamentos, sempre com confirmação do usuário | [Ciclo 2](docs/ciclos/ciclo-2-assistente-flor.md) |
| 3 | Open Finance | Conexão com bancos pelo Open Finance Brasil, com consentimento do usuário, sincronização e conciliação de movimentações | [Ciclo 3](docs/ciclos/ciclo-3-open-finance.md) |

## Estrutura do repositório

```
backend/    # API em Java 25 + Spring Boot 4, PostgreSQL e Flyway
frontend/   # Aplicação em React + TypeScript, Tailwind CSS, Chart.js e PWA
docs/
├── ciclos/   # Planejamento de cada ciclo e regras financeiras implementadas
├── guias/    # Guias do projeto (design, commits, formatação, segurança e desempenho)
└── marca/    # Logos e símbolos da marca (SVG e PNG)
docker-compose.yml  # PostgreSQL para desenvolvimento
```

## Como rodar localmente

Pré-requisitos: Java 25 ou mais novo, Node.js 22 ou mais novo e Docker.

```bash
# 1. Banco de dados
docker compose up -d

# 2. API (http://localhost:8080)
cd backend
./mvnw spring-boot:run

# 3. Aplicação (http://localhost:5173), em outro terminal
cd frontend
npm install
npm run dev
```

Abra http://localhost:5173 e crie uma conta. O frontend repassa as chamadas `/api` para a API.

- **Recuperação de senha:** ainda não há envio de e-mail. Em desenvolvimento, o link de redefinição aparece no log da
  API.
- **Configuração da API** por variáveis de ambiente: `FLORFIN_DB_URL`, `FLORFIN_DB_USER`, `FLORFIN_DB_PASSWORD`,
  `FLORFIN_FRONTEND_URL` e `FLORFIN_COOKIE_SECURE` (use `true` em produção, com HTTPS).

### Testes

```bash
cd backend && ./mvnw test        # regras financeiras + testes de integração (precisa do Docker)
cd frontend && npm run build     # checagem de tipos e build de produção
```

## Guias do projeto

- [Guia de design](docs/guias/design.md): identidade visual, cores, tipografia, componentes e tom de voz.
- [Guia de commits](docs/guias/commits.md): padrão de commits semânticos (`feat:`, `fix:`, `docs:`...).
- [Formatação de código](docs/guias/formatacao.md): indentação e organização por linguagem.
- [Auditoria de segurança](docs/guias/auditoria-seguranca.md): checklist de segurança baseado na OWASP.
- [Otimização de performance](docs/guias/otimizacao-performance.md): checklist de desempenho da aplicação.

## Identidade visual

O símbolo é uma flor plantada num vaso, com uma moeda no lugar do miolo: dinheiro cuidado com paciência, que cresce. O
nome é escrito sempre **FlorFin**, com "Flor" e "Fin" em cores diferentes. Os arquivos da marca estão em
[`docs/marca`](docs/marca), e as regras de uso estão no [guia de design](docs/guias/design.md).

<p align="center">
  <img src="docs/marca/a-symbol.svg" alt="Símbolo FlorFin" width="96">
</p>
