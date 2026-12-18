# Data Model: Consulta de Status de Provedores Externos

## Visão geral

Esta feature não introduz persistência. A seleção do provedor é entrada efêmera da tool; a
resposta validada é uma observação retornada ao agente e não é armazenada.

## Entidades transitórias

### ProviderStatusRequest

| Campo | Tipo | Regras |
|---|---|---|
| `provider` | `github` \| `cloudflare` | Opcional na chamada; assume `github` quando omitido. |

O provedor selecionado determina uma única fonte pública de status, conforme o contrato
[`provider-status-tool.md`](./contracts/provider-status-tool.md).

### ProviderStatusObservation

| Campo | Tipo | Regras |
|---|---|---|
| `status.indicator` | string | Obrigatório; valor publicado pelo provedor, sem enum local. |
| `status.description` | string | Obrigatório; descrição publicada pelo provedor. |

O objeto recebido tem o formato `{ status: { indicator, description } }`. Campos ausentes ou
com tipos diferentes de string tornam a resposta inválida. A observação é formatada como uma
linha compacta para o agente.

## Relações e ciclo de vida

- Uma solicitação seleciona exatamente um provedor.
- Uma consulta bem-sucedida produz uma observação; falhas produzem uma mensagem textual de
  erro em vez de uma observação válida.
- Não há identidade persistente, transição de estado, retenção ou relação com registros de
  incidentes.
