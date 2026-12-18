# Contrato: Orçamentos de Contexto

## Configuração do operador

As variáveis são opcionais, independentes e expressas como inteiros não negativos de tokens estimados.

| Variável | Seção | Default |
|---|---|---:|
| `CONTEXT_BUDGET_SUMMARY` | Resumo da conversa | 200 |
| `CONTEXT_BUDGET_WINDOW` | Histórico recente | 1200 |
| `CONTEXT_BUDGET_MEMORIES` | Memórias recuperadas | 300 |

Uma variável ausente usa seu default. Uma variável definida com string vazia, valor não inteiro, negativo ou fora do intervalo seguro causa erro de validação que identifica a variável; não há fallback silencioso. Zero desativa histórico ou memórias; o resumo sempre é preservado integralmente.

O cálculo de tokens estimados usa a convenção do projeto: comprimento em caracteres dividido por quatro e arredondado para cima. Rótulos e formatação da seção fazem parte de seu orçamento.

## Comportamento de montagem

- Cada estratégia acionada pelo fluxo de chat recebe contexto sujeito à mesma política.
- Resumo, histórico e memórias não compartilham orçamento.
- O resumo usa `cut: "never"` e não é cortado nem omitido, mesmo quando excede o orçamento informativo de 200 tokens; seu valor persistido permanece inalterado.
- O histórico remove as mensagens mais antigas primeiro e mantém a ordem das restantes.
- Memórias são removidas por score crescente até caberem; empates são determinísticos e a ordem relativa das memórias mantidas é preservada.
- Instruções existentes, mensagens de sistema das estratégias e solicitação atual do usuário não são cortadas nem limitadas por esses orçamentos.
- A montagem apresenta as seções na ordem instruções do sistema, resumo, histórico, memórias e mensagem atual do usuário.
- Conteúdo reduzido reflete-se nos campos existentes de `contextBreakdown`; não há mudança de endpoint, formato HTTP ou persistência.

## Compatibilidade e falhas

- Configuração ausente conserva defaults explícitos.
- Configuração inválida falha na validação de entrada, antes de executar a estratégia.
- Aplicar orçamento não faz chamadas adicionais a modelos, stores ou serviços externos.
- A arena isolada, que não monta resumo, histórico ou memórias, não é alterada por este contrato.
