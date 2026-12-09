# AUDITORIA COMPLETA DE SEGURANÇA — FLORFIN

> **Versão Offline APK:** este guia foi escrito para a FlorFin web, com servidor (Java/Spring, PostgreSQL e hospedagem). Nesta cópia não há backend, login nem rede: valem as partes do app (React, dados no SQLite do aparelho, backup e bloqueio por PIN). Veja [versao-offline-apk.md](../ciclos/versao-offline-apk.md).

Atue como um engenheiro de software sênior especializado em segurança de aplicações web, Java/Spring, React, banco de dados, APIs e integrações financeiras.

Seu objetivo é realizar uma auditoria completa de segurança no projeto **FlorFin**. Analise o código-fonte, identifique vulnerabilidades, avalie os riscos e corrija os problemas encontrados.

Não se limite a procurar problemas superficialmente. Inspecione a implementação real, acompanhe o fluxo de dados entre frontend, backend e banco de dados e verifique se as proteções realmente funcionam.

## 1. Reconhecimento e análise da arquitetura

Antes de modificar qualquer arquivo:

- Analise toda a estrutura do projeto.
- Leia a documentação existente.
- Identifique as tecnologias utilizadas.
- Mapeie as rotas, controllers, serviços, modelos e integrações.
- Identifique os pontos de entrada de dados.
- Analise a comunicação entre frontend, backend e banco de dados.
- Identifique funcionalidades restritas e dados sensíveis.
- Mapeie os fluxos de autenticação, autorização e integrações externas.

Crie uma visão geral da arquitetura e identifique os principais pontos de risco.

## 2. Auditoria de segurança da aplicação

Utilize como referência as recomendações da OWASP, especialmente OWASP Top 10.

Verifique:

**Autenticação e autorização**
- Validação de sessões.
- Controle de acesso por perfil.
- Prevenção contra acesso indevido a funcionalidades restritas.
- Proteção contra IDOR.
- Verificação de permissões diretamente no backend.
- Prevenção contra escalonamento de privilégios.
- Segurança no processo de login e logout.

**Banco de dados**
- Proteção contra SQL Injection.
- Uso correto de consultas preparadas.
- Validação e tratamento de parâmetros.
- Proteção das operações de leitura, inserção, atualização e exclusão.
- Verificação de permissões nas operações CRUD.
- Proteção contra manipulação de identificadores.

**Tratamento de entradas e saídas**
- Proteção contra XSS armazenado e refletido.
- Proteção contra CSRF.
- Validação e sanitização de dados.
- Tratamento seguro de textos enviados pelos usuários.
- Prevenção contra execução de comandos ou códigos maliciosos.
- Separação entre dados armazenados e instruções executáveis.

**Sessões e cookies**
- Configuração segura dos cookies.
- Verificação de HttpOnly, Secure e SameSite.
- Proteção contra session fixation.
- Regeneração de identificadores de sessão.
- Expiração e encerramento adequado das sessões.

**Arquivos e uploads**
- Validação de extensão e MIME type.
- Limitação de tamanho.
- Proteção contra upload de arquivos executáveis.
- Geração de nomes seguros.
- Proteção contra path traversal.
- Verificação dos diretórios de armazenamento.

**Configurações**
- Análise dos arquivos de configuração.
- Verificação de mensagens de erro que exponham informações internas.
- Proteção de arquivos sensíveis.
- Análise de permissões de diretórios.
- Verificação de dependências desatualizadas ou vulneráveis.

## 3. Isolamento dos dados entre usuários

A FlorFin guarda dados financeiros pessoais. O principal risco é um usuário conseguir ver ou alterar dados de outro.

Verifique se:

- Todas as rotas da API exigem autenticação, exceto cadastro, login e recuperação de senha.
- Cada consulta ao banco filtra os registros pelo usuário autenticado, e não por um identificador enviado pelo frontend.
- Receitas, despesas, contas, cartões, parcelamentos e faturas de um usuário não podem ser lidos, editados ou excluídos por outro (IDOR).
- Os valores calculados (saldo projetado, faturas, parcelas) são sempre recalculados no backend.
- Alterações de situação (paga, pendente, atrasada) não podem ser forçadas por requisições manipuladas.
- O fluxo de recuperação de senha não revela se um e-mail está cadastrado e usa tokens de uso único com prazo de validade.

Teste especialmente as operações de cadastro, edição, exclusão e alteração de situação dos lançamentos.

## 4. Auditoria das integrações externas

Quando os ciclos seguintes forem implementados, analise as integrações de forma específica.

**Assistente Flor e WhatsApp (Ciclo 2)**
- Como o número de telefone é vinculado à conta do usuário e se esse vínculo pode ser falsificado.
- Se as requisições recebidas do WhatsApp têm a assinatura verificada antes de serem processadas.
- Se a assistente só registra um lançamento depois da confirmação explícita do usuário.
- Se mensagens e áudios maliciosos podem induzir a assistente a acessar dados de outro usuário ou executar ações não pedidas (prompt injection).
- Se áudios e mensagens são armazenados apenas pelo tempo necessário.

**Open Finance (Ciclo 3)**
- Se a FlorFin nunca solicita ou armazena senhas bancárias.
- Como os tokens de acesso do provedor são armazenados (criptografados, fora do código).
- Se a revogação do consentimento interrompe de fato a sincronização.
- Se há proteção contra importação duplicada de movimentações.
- Se os retornos (webhooks) do provedor têm a origem validada.

**Atenção especial:** não considere uma mensagem enviada pelo frontend ou por um canal externo como confiável sem validação no backend.

## 5. Auditoria local do Git e gerenciamento de credenciais

Faça uma análise do repositório e do histórico local de versionamento.

Verifique:

- Arquivos `.env` e outras configurações sensíveis.
- Senhas e credenciais inseridas diretamente no código.
- Tokens de API.
- Chaves privadas.
- Credenciais do banco de dados.
- Arquivos de configuração que não deveriam ser versionados.
- Histórico de commits em busca de informações sensíveis.
- Arquivos que deveriam estar no `.gitignore`.
- Possíveis segredos presentes em versões anteriores dos arquivos.

Analise também se as alterações atuais podem introduzir credenciais no próximo commit.

Não considere que remover uma credencial do código atual resolve o problema se ela continuar presente no histórico do Git.

Não altere o histórico de commits automaticamente. Caso encontre credenciais expostas, identifique o problema e recomende a rotação das respectivas chaves.

**O repositório é público.** Qualquer credencial que chegue a um commit deve ser considerada exposta e rotacionada imediatamente.

## 6. Testes e validação das correções

Após identificar e corrigir as vulnerabilidades:

- Teste os fluxos de autenticação.
- Teste o isolamento de dados entre dois usuários diferentes.
- Teste as operações CRUD.
- Teste o envio de dados maliciosos.
- Teste os uploads.
- Teste os cálculos financeiros (saldos, faturas e parcelas).
- Teste as respostas inválidas das integrações externas, quando existirem.
- Verifique se as correções não quebraram funcionalidades existentes.

Não execute testes destrutivos em dados reais de produção. Utilize um ambiente seguro e dados de teste.

Não considere uma vulnerabilidade corrigida apenas porque o código foi alterado. Sempre que possível, valide o comportamento após a correção.

## 7. Relatório de auditoria

Ao finalizar, documente os resultados em um arquivo:

`docs/relatorios/auditoria-seguranca.md`

O documento deverá apresentar:

- Resumo da auditoria.
- Tecnologias e áreas analisadas.
- Vulnerabilidades encontradas.
- Arquivos envolvidos.
- Descrição dos riscos.
- Nível de criticidade: crítico, alto, médio ou baixo.
- Correções realizadas.
- Testes executados.
- Problemas que permaneceram pendentes.
- Recomendações adicionais.

Diferencie claramente vulnerabilidades confirmadas, possíveis riscos e recomendações preventivas.

## 8. Regras de execução

1. Faça uma análise completa antes de começar a modificar o código.
2. Não altere funcionalidades que não estejam relacionadas às correções de segurança.
3. Preserve a arquitetura e as tecnologias existentes.
4. Não introduza frameworks desnecessários.
5. Não remova funcionalidades para simplesmente eliminar vulnerabilidades.
6. Não utilize soluções superficiais ou validações exclusivamente no frontend.
7. Priorize correções no backend.
8. Não invente mecanismos de segurança sem verificar sua compatibilidade com as tecnologias utilizadas.
9. Não exponha credenciais durante a auditoria.
10. Não faça commits ou pushes automaticamente.
11. Preserve o funcionamento atual do sistema.
12. Caso encontre um problema que exija uma mudança arquitetural significativa, documente o motivo antes de implementá-la.

**Resultado esperado:**

Entregar a FlorFin com as vulnerabilidades identificadas e corrigidas, mantendo suas funcionalidades existentes, com validações efetivas no backend e um relatório técnico documentando todo o processo.

A auditoria deve ser baseada no código real do projeto. Não marque itens como seguros sem verificar sua implementação.
