# Modelo de dados: Resiliência de Modelo

A feature não altera o esquema SQLite nem adiciona tabelas persistidas. Os novos contratos operam na configuração de ambiente, nos eventos transitórios de trace, nas métricas de resposta e nos erros de domínio.

## 1. Configuração de ambiente de modelos (`ModelEnvironmentConfig`)

Validada com Zod na fronteira de criação do modelo (`src/agents/model.ts`) e na inicialização do servidor HTTP (`src/http/server.ts`).

| Campo | Tipo | Obrigatório | Regra de validação |
|---|---|---:|---|
| `OPENROUTER_API_KEY` | `string` | Sim | Não vazia após `trim()`. Nunca registrada em logs, traces ou respostas HTTP. |
| `OPENROUTER_MODEL` | `string` | Sim | Não vazia após `trim()`. Identificador do modelo primário. |
| `OPENROUTER_MODEL_FALLBACK` | `string` | Sim | Não vazia após `trim()`. Identificador do modelo reserva acionado após esgotamento do primário. |

Opções internas da fábrica (`CreateModelOptions`, opcionais para composição e testes determinísticos):

| Campo | Tipo | Padrão | Regra |
|---|---|---|---|
| `maxPrimaryAttempts` | `number` (inteiro positivo) | `2` | Número total de tentativas no modelo primário por chamada (`stopAfterAttempt` em `withRetry`) antes de acionar o modelo reserva. |
| `clientFactory` | `(modelName: string, apiKey: string) => BaseChatModel` | fábrica `ChatOpenAI` (`temperature: 0`, `maxRetries: 0`) | Permite injetar modelos fake determinísticos nos testes sem rede externa. |

## 2. Evento de trace `fallback`

Estende a união discriminada `TraceEventDraft` em `src/agents/types.ts`. Mantém `node` obrigatório em `TraceEventDraft` e `sequence` inteiro positivo atribuído por `sequenceTraceEvents`.

| Campo | Tipo | Obrigatório | Regra |
|---|---|---:|---|
| `type` | `"fallback"` | Sim | Discriminador do evento de acionamento do modelo reserva. |
| `node` | `GraphNode` | Sim | Nó onde ocorreu a troca (`"context"`, `"router"`, `"react"`, `"plan-and-execute"`, `"reflect:react"` ou `` `reflect:${string}` ``). |
| `sequence` | `number` | Sim (em `TraceEvent`) | Inteiro positivo sequencial atribuído na ordenação final do trace. |
| `fromModel` | `string` | Sim | Identificador do modelo primário que esgotou suas tentativas (`OPENROUTER_MODEL`). |
| `toModel` | `string` | Sim | Identificador do modelo reserva que atendeu à chamada (`OPENROUTER_MODEL_FALLBACK`). |
| `reason` | `string` | Sim | Resumo operacional sanitizado e não vazio (ex.: `"Falha no modelo primário após novas tentativas; modelo reserva acionado."`), sem credenciais nem mensagem bruta do provedor. |

Regras de emissão:
- Emitido **somente** quando o modelo primário falha em todas as suas tentativas e o modelo reserva conclui aquela chamada com sucesso.
- **Não** é emitido quando o modelo primário sucede na 1ª tentativa ou se recupera em nova tentativa automática.
- Em turnos com múltiplas chamadas síncronas ao modelo, cada chamada que recorrer com sucesso ao modelo reserva emite seu próprio evento `fallback` posicionado antes do resultado produzido por aquela chamada.

## 3. Métricas de resposta do chat (`ChatMetrics`)

Estende `metrics` retornado por `ChatService.execute` e serializado por `POST /chat`:

| Campo | Tipo | Regra |
|---|---|---|
| `llmCalls` | `number` | Contagem existente de chamadas lógicas concluídas no turno (sumarização + roteador automático + estratégia/reflexão). |
| `latencySeconds` | `number` | Latência do processamento em segundos com até 3 casas decimais (contrato HTTP atual). |
| `historyMessages` | `number` | Quantidade de mensagens históricas carregadas na janela recente. |
| `promptTokens` | `number \| null` | Soma real de tokens de entrada reportados pelas chamadas concluídas do turno, ou `null` quando indisponível. |
| `modelUsed` | `string \| null` | `OPENROUTER_MODEL_FALLBACK` se houve ao menos um fallback síncrono bem-sucedido no turno; caso contrário, `OPENROUTER_MODEL` (ou `null` apenas em testes isolados com dublês puros sem configuração de modelo). |
| `contextBreakdown` | `ContextBreakdown` | Estimativas existentes por seção (`instructions`, `memories`, `history`, `userMessage`). |

## 4. Erro de domínio (`ModelUnavailableError`)

Definido em `src/services/domain-errors.ts`:

| Propriedade | Valor / Tipo | Regra |
|---|---|---|
| `name` | `"ModelUnavailableError"` | Herdado de `DomainError`. |
| `code` | `"MODEL_UNAVAILABLE"` | Código estável traduzido na borda HTTP. |
| `message` | `"Language model operation failed"` | Mensagem interna fixa e sanitizada. |
| `cause` | `unknown` | Erro subjacente preservado apenas internamente para diagnóstico seguro, nunca serializado na resposta HTTP. |

## 5. Transições de estado por chamada resiliente ao modelo

1. **Tentativa primária 1..N (`N = maxPrimaryAttempts`)**:
   - Sucesso em qualquer tentativa `<= N`: retorna resposta do primário; marca uso do primário no escopo do turno; nenhum evento `fallback` é emitido.
   - Falha na tentativa `< N`: `withRetry` executa nova tentativa no primário.
   - Falha na tentativa `N`: `withFallbacks` transfere a execução para o modelo reserva.
2. **Tentativa no modelo reserva**:
   - Sucesso: retorna resposta do reserva; emite evento `fallback` no nó ativo; marca `modelUsed = OPENROUTER_MODEL_FALLBACK` no escopo do turno.
   - Falha (com requisição ainda dentro do prazo): lança `ModelUnavailableError`, interrompendo o fluxo antes de persistir resposta do assistente e resultando em HTTP `503`.
   - Falha com `AbortSignal` já abortado por timeout do `ChatService`: preserva `ChatTimeoutError`, resultando em HTTP `504`.
