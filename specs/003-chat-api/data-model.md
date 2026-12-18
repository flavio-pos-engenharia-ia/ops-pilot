# Modelo de dados: API de Chat

O endpoint não persiste conversas. As entidades abaixo existem apenas durante uma solicitação e reutilizam os contratos de estratégia existentes.

## Solicitação de chat

Representa os dados aceitos de um cliente.

| Campo | Tipo | Obrigatório | Regra |
|---|---|---:|---|
| `message` | string | Sim | Após trim, deve conter pelo menos um caractere; incluído em `StrategyInput.question` junto às orientações de resposta. |
| `strategy` | string | Não | Nome de estratégia base registrada; padrão `react`. Nome não registrado resulta em HTTP 422. |
| `reflect` | boolean | Não | Padrão `false`; quando `true`, envolve a estratégia selecionada com Reflection. |
| `includeTrace` | boolean | Não | Padrão `false`; quando `true`, inclui o trace na resposta HTTP para diagnóstico. |

O `ChatService` completa a entrada interna com `maxIterations: 8`, alinhado ao padrão da arena.

## Estratégia registrada

Uma estratégia registrada é uma entrada imutável do registro de nomes para implementações `ReasoningStrategy`.

| Atributo | Descrição |
|---|---|
| `name` | Nome estável usado pelo campo `strategy`, inicialmente `react` ou `plan-and-execute`. |
| `run` | Operação assíncrona que recebe `StrategyInput` e retorna um `StrategyResult`. |

O wrapper de reflexão é aplicado à implementação selecionada por solicitação e não altera as entradas base do registro.

## Resultado interno de estratégia

É o `StrategyResult` existente. Ele continua carregando trace e latência em milissegundos internamente; o benchmark e as estratégias continuam usando esse contrato sem alteração.

| Campo | Tipo | Descrição |
|---|---|---|
| `answer` | string | Resposta final da estratégia. |
| `trace` | `TraceEvent[]` | Eventos tipados em sequência, podendo incluir `critique` quando reflexão está ativa. |
| `metrics` | `StrategyMetrics` | `llmCalls` e `latencyMs` retornados pela execução selecionada. |

## Resposta HTTP de chat

O controller apresenta o resultado interno sem alterar a estratégia:

| Campo | Tipo | Regra |
|---|---|---|
| `answer` | string | Resposta final da estratégia. |
| `metrics.llmCalls` | number | Quantidade de chamadas à LLM. |
| `metrics.latencySeconds` | number | Latência convertida de milissegundos para segundos. |
| `trace` | `TraceEvent[]` | Omitido por padrão; incluído somente quando `includeTrace` é `true`. |

## Erros de fronteira

| Condição | HTTP | Dados retornados |
|---|---:|---|
| Corpo inválido | 400 | `issues` do Zod, sem executar estratégia. |
| Estratégia não registrada | 422 | Código e mensagem explícitos de erro, sem executar estratégia. |
| Prazo total excedido | 504 | Código e mensagem explícitos de timeout. |
| Falha inesperada | 500 | Erro genérico, sem expor detalhes internos. |

Erros não constituem resultados de chat e nunca incluem resposta, trace ou métricas de sucesso.
