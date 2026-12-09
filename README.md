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
serviços** que a versão principal usa para ficar no ar. Tudo fica dentro de um
aplicativo Android instalável: o banco de dados (SQLite) e as regras financeiras rodam no próprio aparelho, sem servidor
e sem internet.

### Como funciona

- **Capacitor** empacota o app React num APK Android.
- **SQLite** no celular guarda os dados (no lugar do PostgreSQL da versão principal).
- As **regras financeiras** (faturas, parcelamentos, recorrências e saldo disponível) rodam em TypeScript dentro do
  app, portadas do backend Java com os mesmos testes.
- **Sem login:** o app tem um único usuário e pede só o nome no primeiro uso. Há **bloqueio opcional** por PIN ou
  digital.
- **Backup** por arquivo (gerar e restaurar no Perfil), já que os dados ficam só no aparelho.

## Roadmap

O projeto está dividido em ciclos. Cada ciclo só começa depois que o anterior for concluído e aprovado.

| Ciclo | Tema | O que entrega | Documento |
|---|---|---|---|
| 1 | Aplicação financeira offline (APK) | App Android instalável com tudo incluso: receitas, despesas, contas, cartões e parcelamentos; painel, calendário financeiro e relatórios; banco SQLite no celular, sem login e sem servidor; backup por exportação de arquivo | [Versão Offline](docs/ciclos/versao-offline-apk.md) · [Ciclo 1](docs/ciclos/ciclo-1-mvp.md) · [regras financeiras](docs/ciclos/ciclo-1-regras-financeiras.md) |
| 2 | Assistente Flor | Assistente virtual de IA que transforma mensagens de texto ou áudio em lançamentos, sempre com confirmação do usuário. A ligação com o WhatsApp ainda depende de um teste de viabilidade, já que receber mensagens exige um serviço online | [Ciclo 2](docs/ciclos/ciclo-2-assistente-flor.md) |

## Estrutura do repositório

```
frontend/
├── src/
│   ├── core/     # Regras financeiras, API local, backup e bloqueio (TypeScript, com testes)
│   ├── db/       # Esquema SQLite, migrações e drivers (Android e navegador)
│   └── ...       # Telas, componentes e layout em React + Tailwind CSS + Chart.js
├── android/      # Projeto Android gerado pelo Capacitor
└── assets/       # Imagens de origem do ícone e da tela de abertura
docs/
├── ciclos/   # Planejamento de cada ciclo, regras financeiras e o plano da versão offline
├── guias/    # Guias do projeto (design, commits, formatação, segurança e desempenho)
└── marca/    # Logos e símbolos da marca (SVG e PNG)
```

## Como gerar o APK

Pré-requisitos: Node.js 22 ou mais novo, Android SDK (o do Android Studio serve) e JDK 21. O caminho do SDK vai em
`frontend/android/local.properties` (`sdk.dir=/caminho/do/Android/Sdk`), que não é versionado.

```bash
cd frontend
npm install
npm run apk
```

O APK sai em `frontend/android/app/build/outputs/apk/debug/app-debug.apk`. Para instalar, passe o arquivo para o
celular e abra (o Android pede para permitir a instalação), ou, com o celular no cabo e a depuração USB ligada:

```bash
adb install -r frontend/android/app/build/outputs/apk/debug/app-debug.apk
```

Se o Java padrão da máquina for mais novo que o 21, rode com `JAVA_HOME` apontando para o JDK 21. Instalar uma versão
nova por cima mantém os dados; desinstalar apaga (gere um backup antes).

### Rodar no navegador (desenvolvimento)

```bash
cd frontend
npm run dev   # http://localhost:5173
```

No navegador o banco é o mesmo SQLite (em WebAssembly), salvo no IndexedDB. A digital e o compartilhamento do backup só
existem no celular.

### Testes

```bash
cd frontend
npm test               # regras financeiras, API local, backup, bloqueio e banco
npm run test:coverage  # o mesmo, com a cobertura de src/core e src/db
npm run build          # checagem de tipos e build
```

## Guias do projeto

- [Guia de design](docs/guias/design.md): identidade visual, cores, tipografia, componentes e tom de voz.
- [Guia de commits](docs/guias/commits.md): padrão de commits semânticos (`feat:`, `fix:`, `docs:`...).
- [Formatação de código](docs/guias/formatacao.md): indentação e organização por linguagem.
- [Auditoria de segurança](docs/guias/auditoria-seguranca.md): checklist de segurança baseado na OWASP.
- [Otimização de performance](docs/guias/otimizacao-performance.md): checklist de desempenho da aplicação.

## Identidade visual

O dinheiro cuidado com paciência, que cresce. O
nome é **FlorFin**. Os arquivos da marca estão em
[`docs/marca`](docs/marca), e as regras de uso estão no [guia de design](docs/guias/design.md).

<p align="center">
  <img src="docs/marca/a-symbol.svg" alt="Símbolo FlorFin" width="96">
</p>
