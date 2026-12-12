# FlorFin — Ciclo 1: Regras financeiras implementadas

**Tipo de documento:** Especificação das regras (item 3 do [planejamento do Ciclo 1](ciclo-1-mvp.md))\
**Projeto:** FlorFin\
**Versão:** 1.2\
**Código:** `backend/src/main/java/br/com/florfin/finance/Ledger.java` e `card/InvoiceCycle.java`\
**Testes:** `LedgerTest`, `InvoiceCycleTest`, `InstallmentSplitTest` e `ApiIntegrationTest`

> Estas são as regras adotadas na primeira implementação. Qualquer mudança deve vir acompanhada de um teste que a
> descreva.

## 1. Saldo atual, saldo projetado e disponível para gastar

- **Saldo de uma conta** = saldo informado pelo usuário + receitas recebidas − despesas pagas − faturas pagas por essa
  conta, contando só o que foi concluído **na data do saldo informado ou depois**. O que aconteceu antes já está dentro
  do saldo informado e não é contado de novo.
- **Saldo atual** = soma dos saldos das contas ativas. Contas arquivadas ficam de fora.
- **Saldo projetado em uma data** = saldo atual + receitas previstas − despesas pendentes − faturas não pagas, com data
  até aquele dia.
- **Disponível para gastar** = saldo atual − tudo o que ainda precisa ser pago até o fim do mês (despesas pendentes,
  atrasadas e faturas em aberto). **Receitas previstas não entram**: só contam depois de recebidas. Ex.: saldo
  R$ 1.500,00 e R$ 200,00 comprometidos → R$ 1.300,00 disponíveis. (Até a versão 1.0, era o menor saldo projetado do
  mês, que contava receitas futuras.)
- **Dívidas e despesas do mês** (painel) = o mesmo total comprometido, incluindo atrasos de meses anteriores.
- O saldo de cada conta é **sempre calculado** a partir dos lançamentos, nunca guardado. Por isso pagar, desfazer o
  pagamento, editar o valor ou a conta, ou excluir um lançamento ajusta o saldo sozinho: não existe estorno à parte que
  possa ficar esquecido, e a mesma movimentação nunca é contada duas vezes.
- A tela deixa claro que o saldo é o informado pelo usuário, e não o saldo real do banco.

## 2. Receitas e despesas

| Situação mostrada | Quando |
|---|---|
| Prevista | Receita ainda não recebida |
| Recebida | Receita marcada como recebida |
| Pendente | Despesa ainda não paga, com vencimento hoje ou depois |
| Atrasada | Despesa não paga com vencimento antes de hoje |
| Paga | Despesa marcada como paga |
| No cartão | Compra feita no cartão de crédito |

- Marcar como paga ou recebida exige a **conta** e uma **data que não seja no futuro**. O valor efetivo pode ser
  diferente do previsto.
- Uma despesa pendente sai da projeção e entra no saldo atual quando é paga: o mesmo compromisso nunca é descontado
  duas vezes.
- **Atrasos continuam comprometendo o saldo:** na projeção, uma despesa atrasada é tratada como se vencesse hoje.
- É possível reabrir um lançamento concluído (desfazer o pagamento ou o recebimento): o valor volta para a conta.
- Um lançamento concluído não pode ficar sem conta: o valor sumiria do saldo.
- Excluir um lançamento pago ou recebido tira o efeito dele do saldo da conta. A tela avisa antes de confirmar.
- Parcelas não são excluídas uma a uma: a exclusão de uma parcela (pela lista ou pela edição) exclui o parcelamento.
- **Receita lançada à mão é sempre avulsa** (um Pix, um trabalho extra, uma venda): é registrada quando o dinheiro
  entra, já como **recebida**, com a data do recebimento (que não pode ser no futuro), numa **carteira obrigatória** e
  **sem repetição**. O que entra regularmente (salário, auxílio) é configurado na carteira (item 3.1). Receitas de
  parcelamentos seguem o item 5.

## 3. Recorrência

- Lançamentos que se repetem geram as ocorrências dos **próximos 12 meses** (semanal: 52 semanas; quinzenal, a cada
  14 dias: 26 ocorrências; anual: 3 anos), ligadas pelo mesmo `seriesId`.
- Datas mensais partem sempre da data original: um lançamento no dia 31 cai no último dia dos meses mais curtos e volta
  ao dia 31 quando o mês tem 31 dias.
- Editar ou excluir pode valer para **só este** lançamento ou para **este e os próximos ainda pendentes**. Ocorrências
  futuras que já foram pagas ou recebidas ficam no histórico.
- **Pendente:** estender a série automaticamente quando o horizonte de 12 meses estiver acabando.

## 3.1. Carteiras e recebimento regular

- Na interface, as contas se chamam **carteiras**: onde o dinheiro entra e fica (a conta do salário, um auxílio,
  trabalhos extras, o cartão de débito, o dinheiro em espécie).
- No primeiro uso, ao informar o nome, o app cria duas carteiras zeradas: **Dinheiro em espécie** e **Salário**.
- O saldo informado vale a partir do dia do cadastro: a data do saldo não é mais perguntada (a API ainda aceita uma
  data; sem ela, usa hoje).
- A carteira pode ter um **recebimento regular** (semanal, quinzenal ou mensal; ex.: salário de R$ 1.500,00 todo dia
  5). A descrição do recebimento é o nome da carteira. (A API ainda aceita um recebimento avulso previsto, mas a
  interface não oferece mais essa opção.)
- O recebimento regular gera receitas **previstas** na conta, pela mesma regra de recorrência. Elas aparecem em
  "Receitas previstas" e **não aumentam o saldo** até o recebimento ser confirmado.
- O primeiro recebimento precisa ser de hoje em diante (a partir da data do saldo): o que entrou antes já está no saldo.
- Alterar o recebimento refaz só as previsões futuras ainda pendentes, a partir do dia seguinte à última ocorrência
  mantida (recebida ou atrasada): nada se repete na mesma data. Encerrar o recebimento remove as previsões futuras.
- Uma carteira com pagamento ou recebimento confirmado (ou fatura paga por ela) **não pode ser excluída**, só
  arquivada, para preservar o histórico e os saldos passados. Sem movimentações, excluir a carteira leva junto as
  previsões dela.

## 4. Cartões de crédito

- O cartão de crédito serve para acompanhar o limite e as datas da fatura. O **nome do cartão é a instituição**
  (Nubank, PicPay, Banco do Brasil…): o campo de instituição saiu do formulário. Cartão de débito é uma carteira.
- A fatura é identificada pelo **mês em que fecha**.
- Compras feitas **antes** do dia de fechamento entram na fatura do mesmo mês. Compras **no dia do fechamento ou
  depois** entram na fatura do mês seguinte.
- Se o dia de vencimento é maior que o de fechamento, a fatura vence no mesmo mês em que fecha; senão, no mês seguinte.
- Dias que não existem no mês (ex.: 31 em fevereiro) viram o último dia do mês.
- **Compras no cartão não mexem no saldo das contas.** Só o **pagamento da fatura** sai de uma conta, na data em que foi
  pago. Assim a compra não é contada duas vezes.
- Situação da fatura: **aberta** (antes do fechamento), **fechada** (fechou e não venceu), **atrasada** (venceu sem
  pagamento) e **paga**.
- Pagar a fatura registra o valor total dela. O pagamento pode ser desfeito.
- **Limite disponível** = limite total − tudo o que ainda não foi pago no cartão, inclusive parcelas futuras. Uma compra
  parcelada ocupa o **total** no limite; cada parcela volta para o limite quando a fatura dela é paga. Uma assinatura ocupa
  só a cobrança do mês (item 5.1).
- Em "Nova compra" no cartão, o tipo de compra é **À vista**, **Parcelada** (vira um parcelamento, item 5) ou
  **Assinatura** (item 5.1). No cartão não há mais "repetição": o que se repete todo mês é assinatura.
- Mudar o dia de fechamento vale para compras novas: as já lançadas continuam na fatura em que foram registradas.
- **Parcelas futuras** (painel e tela de cartões) = parcelas em faturas depois da fatura mostrada, ainda não pagas.

## 5. Parcelamentos

- O usuário informa o **valor da parcela** e a **quantidade**; o total é parcela × quantidade e aparece no formulário
  antes de salvar. (A API ainda aceita o valor total, de quem o envia: nesse caso o total é dividido em parcelas iguais
  arredondadas para baixo e a diferença de centavos vai para a **última parcela**. Ex.: R$ 100,00 em 3x = 33,33 + 33,33 +
  33,34.)
- **Onde foi feita a compra**: um cartão cadastrado ou outra forma (boleto, carnê, Pix ou débito em conta, outra).
  Receitas parceladas não têm forma de pagamento.
- Parcelamento e compra parcelada no cartão são **um registro só**: o mesmo parcelamento aparece na tela de
  parcelamentos e, no cartão, uma parcela em cada fatura. Não há lançamento à parte da compra.
- No cartão, a primeira parcela entra na fatura da data da compra e cada parcela seguinte na fatura do mês seguinte.
  Parcelas no cartão são sempre mensais.
- Fora do cartão, cada parcela é uma despesa (ou receita) pendente com a sua data.
- Uma parcela no cartão conta como paga quando a fatura em que ela está é paga.
- Parcelas não são excluídas uma a uma: exclui-se o parcelamento inteiro.
- **Progresso**: "Parcela X de N" conta as parcelas que já chegaram (fora do cartão, a data passou; no cartão, a parcela
  está na fatura atual ou numa anterior), ou as pagas, se forem mais. "Faltam" são as parcelas ainda não pagas.
- Parcelamentos salvos antes desta regra (migração V3) ganham a forma de pagamento: no cartão, cartão; despesas fora do
  cartão, "outra forma". Valores e parcelas não mudam.

## 5.1. Assinaturas no cartão

- Assinatura (Netflix, plano de celular) tem nome, **valor mensal**, **dia da cobrança**, cartão e categoria.
- A primeira cobrança é a próxima data de cobrança a partir de hoje: se o dia já passou neste mês, começa no mês seguinte.
- Todo mês a cobrança entra **sozinha** na fatura, quando o mês chega (cada vez que o app lê os dados, os meses que
  chegaram e ainda não foram lançados entram, uma vez cada). A data é o dia da cobrança (31 em fevereiro vira o último dia)
  e a fatura segue o fechamento do cartão.
- **Só a cobrança do mês ocupa o limite**: os meses seguintes não são lançados antes da hora, então não reservam limite
  (diferente do parcelamento).
- **Reajuste**: mudar o valor (ou o dia) vale para a cobrança que ainda não aconteceu e para os meses seguintes; as já
  cobradas ficam como foram.
- **Pausar**: a cobrança do mês que ainda não aconteceu sai da fatura e nada é lançado até retomar. Ao **retomar**, volta a
  cobrar a partir do mês atual; os meses pausados não são cobrados.
- **Cancelar**: para de entrar nas faturas seguintes; o que já foi cobrado fica. Cancelada não pode ser retomada.
- A cobrança na fatura não é editada nem excluída sozinha: muda-se pela assinatura.
- A tela de assinaturas lista as ativas com o **total mensal** gasto com elas; pausadas e canceladas ficam em abas.

## 6. Resumo do mês, relatórios e histórico

- O resumo do mês usa a **data de vencimento**. Compras no cartão entram pelo valor da **fatura que vence no mês**,
  nunca compra a compra.
- **Total comprometido** = tudo o que ainda falta pagar até o fim do mês, incluindo atrasos de meses anteriores.
- Nos relatórios por categoria, cada compra aparece **uma vez**, pela data em que foi feita.
- A virada do mês não apaga nada: o histórico é calculado a partir dos lançamentos guardados.

## 7. Isolamento dos dados

- Toda consulta filtra pelo usuário autenticado, obtido da sessão (`CurrentUser`), nunca de um identificador enviado
  pelo frontend.
- Contas, cartões e categorias citados numa requisição são conferidos antes de serem usados (`OwnedRefs`): ninguém
  consegue lançar usando a conta de outra pessoa.
