# Pesquisa: Resiliência de Modelo

## Contexto levantado

- O projeto usa TypeScript ESM strict, Node.js 24 LTS, `@langchain/core` (`^1.5.1`), `@langchain/langgraph` (`^1.7.5`), `@langchain/openai` (`^1.8.5`), Express 5, Zod 4 e `node:test`.
- `src/agents/model.ts` valida atualmente `OPENROUTER_API_KEY` e `OPENROUTER_MODEL` com Zod e instancia `ChatOpenAI` apontando para `https://openrouter.ai/api/v1` com `temperature: 0`.
- Os consumidores do modelo esperam um `BaseChatModel` com suporte a três formas de uso:
  1. `model.invoke(...)` direto (`src/services/conversation-summarizer.ts`);
  2. `model.withStructuredOutput(schema, { includeRaw })` (`src/agents/production-graph.ts`, `src/agents/reflection.ts`, `src/agents/plan-and-execute.ts`, `src/memory/learning-reflector.ts`);
  3. `model.bindTools(...)` e detecção `_isBaseChatModel` (`_modelType` + `bindTools`) exigida por `createReactAgent` em `@langchain/langgraph/prebuilt` (`src/agents/react.ts`) e pelo executor de `src/agents/plan-and-execute.ts`.
- Em `@langchain/core/runnables`, `runnable.withRetry({ stopAfterAttempt })` retorna `RunnableRetry` (baseado em `pRetry`) e `runnable.withFallbacks([fallback])` retorna `RunnableWithFallbacks`. Um `RunnableWithFallbacks` puro **não** herda de `BaseChatModel` nem expõe `bindTools` ou `withStructuredOutput`; além disso, quando tanto o runnable principal quanto todos os fallbacks lançam erro, `RunnableWithFallbacks.invoke` relança o `firstError` (o erro do primário).
- `src/http/server.ts` já traduz erros de domínio de indisponibilidade (`MemoryUnavailableError`, `ConversationSummaryUnavailableError`) para HTTP `503` com payload `{ error: { code, message } }`, `ChatTimeoutError` para `504` e erros inesperados genéricos para `500`.

## Decisões

### 1. Composição de `withRetry` e `withFallbacks` preservando o contrato `BaseChatModel`

- **Decision**: Implementar em `src/agents/model.ts` um adaptador `ResilientChatModel extends BaseChatModel` que encapsula duas instâncias `BaseChatModel` (primário `OPENROUTER_MODEL` e reserva `OPENROUTER_MODEL_FALLBACK`, ambas com `maxRetries: 0` no cliente `ChatOpenAI` para evitar multiplicação oculta de tentativas do SDK) e compõe todo ponto de invocação (`.invoke` / `_generate`, `.bindTools` e `.withStructuredOutput`) por meio de `primaryRunnable.withRetry({ stopAfterAttempt }).withFallbacks([observedFallbackRunnable])`.
- **Rationale**: Atende literalmente ao requisito arquitetural de usar `withRetry` no primário e `withFallbacks([reserva])` na fábrica `model.ts`, ao mesmo tempo em que preserva `BaseChatModel`, `_modelType()`, `bindTools()` e `withStructuredOutput()` exigidos por `createReactAgent`, `plan-and-execute`, `reflection`, `production-graph`, `conversation-summarizer` e `learning-reflector`, sem alterar assinaturas de `modelFactory: () => BaseChatModel`.
- **Alternatives considered**:
  - Retornar `RunnableWithFallbacks` diretamente de `createModel()`: rejeitado porque quebra a compilação TypeScript (`BaseChatModel`) e falha em tempo de execução em `createReactAgent` (`llm must define bindTools method`) e em `withStructuredOutput`.
  - Implementar laço manual `try/catch` sem `withRetry`/`withFallbacks`: rejeitado por contrariar o uso explícito dos primitivos de resiliência do LangChain solicitados para `model.ts`.

### 2. Política de tentativas no primário e injeção determinística para testes

- **Decision**: Configurar `stopAfterAttempt: 2` por padrão no `withRetry` do modelo primário (1 tentativa inicial + 1 nova tentativa automática antes do fallback) e aceitar opções opcionais na fábrica (`maxPrimaryAttempts` e `clientFactory`) para permitir testes determinísticos locais com modelos fake sem chamadas HTTP ao OpenRouter.
- **Rationale**: `RunnableRetry` aplica espera com jitter entre tentativas; `stopAfterAttempt: 2` absorve falhas transitórias pontuais sem comprometer o prazo global de 180s do `/chat` em estratégias multi-etapa (como `plan-and-execute` ou `reflect:react`). Desativar `maxRetries` interno do `ChatOpenAI` (`maxRetries: 0`) garante contagem previsível de tentativas.
- **Alternatives considered**:
  - `stopAfterAttempt: 3` ou superior combinando com `maxRetries` padrão do `ChatOpenAI`: rejeitado porque multiplicaria tentativas por chamada e elevaria a latência acumulada em fluxos com múltiplas chamadas de LLM.

### 3. Captura contextual do evento `fallback` e de `metrics.modelUsed`

- **Decision**: Utilizar `AsyncLocalStorage` (`node:async_hooks`) em `src/agents/model.ts` para manter um observador de resiliência por turno e por nó de execução (`GraphNode`), aliado a marcação por mensagem (`WeakMap<object, FallbackNotice>`) para chamadas que retornam `AIMessage` em `createReactAgent`:
  - Quando o primário responde (na 1ª tentativa ou no retry), o observador registra `primaryModel` sem emitir evento.
  - Quando o primário esgota suas tentativas e o reserva responde com sucesso, o wrapper do reserva registra o acionamento no observador do nó ativo (`{ type: "fallback", fromModel, toModel, reason }`), marca `fallbackModel` como utilizado no turno e associa a ocorrência à `AIMessage` retornada (permitindo que `react.ts` posicione o evento `fallback` exatamente antes dos eventos derivados daquela mensagem no trace).
  - Chamadas fora de escopo síncrono de turno (como `learningReflector` em background após o envio da resposta HTTP) continuam usando retry + fallback normalmente, sem poluir o `trace` nem `metrics.modelUsed` do turno encerrado.
- **Rationale**: Permite observar fallbacks em todas as etapas síncronas (`context`/sumarização, `router`, `react`, `plan-and-execute` e `reflect:react`) preservando o campo obrigatório `node` e a ordem cronológica dos eventos do trace, sem acoplar detalhes de transporte HTTP às estratégias nem quebrar dublês existentes nos testes unitários.
- **Alternatives considered**:
  - Alterar o tipo de retorno de todas as chamadas `invoke`/`withStructuredOutput`/`bindTools` para tuplas customizadas: rejeitado por ser incompatível com `createReactAgent` do LangGraph e exigir reescrita invasiva de todos os consumidores.

### 4. Regra de cálculo de `metrics.modelUsed`

- **Decision**: Em `ChatService`, `metrics.modelUsed` recebe:
  1. `OPENROUTER_MODEL_FALLBACK` se ao menos uma chamada síncrona do turno recorreu com sucesso ao modelo reserva;
  2. caso contrário, `OPENROUTER_MODEL` se chamadas síncronas foram atendidas pelo modelo primário (ou o `primaryModel` configurado nas dependências do serviço na inicialização real do servidor);
  3. `null` apenas em testes unitários isolados que injetam dublês puros de estratégia/roteador sem `createModel` e sem `primaryModel` configurado, evitando leitura implícita de `process.env`.
- **Rationale**: Garante invariante direta com o trace em produção (`evento fallback presente <=> metrics.modelUsed === OPENROUTER_MODEL_FALLBACK`; ausência de fallback `=> metrics.modelUsed === OPENROUTER_MODEL`), mantendo os testes unitários herméticos em relação ao ambiente local (mesmo padrão adotado por `promptTokens: null` na feature 010).
- **Alternatives considered**:
  - Ler `process.env.OPENROUTER_MODEL` diretamente dentro de `ChatService` como fallback de teste: rejeitado por violar o isolamento determinístico dos testes e o Princípio IV da Constituição.

### 5. Tradução de falha total (primário + reserva) para `ModelUnavailableError` -> HTTP `503`

- **Decision**: Definir `ModelUnavailableError extends DomainError` (`code = "MODEL_UNAVAILABLE"`) em `src/services/domain-errors.ts`. Na composição `primaryWithRetry.withFallbacks([observedFallback])`, capturar a falha terminal quando ambos falharem: se o `AbortSignal` da requisição já estiver abortado pelo timeout do chat, propagar o cancelamento para preservar `ChatTimeoutError` (`504`); caso contrário, lançar `ModelUnavailableError`. Em `src/http/server.ts`, mapear `ModelUnavailableError` para HTTP `503` com `{ error: { code: "MODEL_UNAVAILABLE", message: "Language model is temporarily unavailable" } }` e log sanitizado apenas com `error.name`.
- **Rationale**: Respeita a arquitetura em camadas da Constituição (Princípio I), evita que `RunnableWithFallbacks` masque a falha final com erro genérico `500`, preserva `504` em timeouts e `500` para defeitos internos não relacionados à disponibilidade de modelos (como validado nos testes existentes de `server.test.ts`) e impede persistência de resposta parcial do assistente ou vazamento de segredos.
- **Alternatives considered**:
  - Mapear qualquer `Error` lançado por estratégias para `503`: rejeitado porque mascararia bugs internos de programação como indisponibilidade externa e quebraria o contrato existente de erro `500` para falhas internas inesperadas.

## Questões pendentes

Nenhuma questão pendente; todos os pontos técnicos foram resolvidos com as dependências já instaladas no repositório.
