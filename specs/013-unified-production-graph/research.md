# Pesquisa: Unified Production Graph

## Contexto levantado

- O projeto usa TypeScript ESM strict, Node.js 24, LangChain, LangGraph, Zod, Express e `node:test`; as dependências necessárias já estão em `package.json`.
- `src/agents/index.ts` registra duas estratégias base: `react` e `plan-and-execute`.
- `withReflection` em `src/agents/reflection.ts` decora uma estratégia base e nomeia o wrapper `reflect:<nome-base>`. O chat atual aceita `reflect` como booleano; não há uma terceira estratégia independente registrada.
- `src/agents/plan-and-execute.ts` já compõe um `StateGraph`, enquanto `src/agents/react.ts` usa o agente prebuilt do LangGraph.
- `ChatService` reúne histórico, resumo e memórias, constrói o contexto, seleciona a estratégia e mantém o prazo de execução. `POST /chat` e validação de entrada ficam em `src/http/server.ts` e `src/controllers/chat-controller.ts`.
- `TraceEvent` em `src/agents/types.ts` possui uma união discriminada e sequência. `createTraceRecorder` e `sequenceTraceEvents` em `src/agents/trace.ts` preservam ordem e formatação.
- O contrato atual permite `strategy`, `reflect` e `includeTrace`; o trace só é incluído na resposta HTTP quando pedido.

## Decisões

### Grafo e encaminhamento

- **Decision**: Implementar a orquestração do chat como `StateGraph` tipado em `src/agents/production-graph.ts`, com nós de contexto, roteador, uma das três estratégias e resposta. O roteador usa uma aresta condicional para escolher o próximo nó.
- **Rationale**: O projeto já usa `StateGraph`; a API atual do LangGraph define o fluxo por nós e arestas condicionais sobre estado compartilhado. O padrão mantém topologia controlada e torna nós e transições testáveis.
- **Alternatives considered**: Encadear estratégias com condicionais dentro de `ChatService`; rejeitado por manter seleção e orquestração fora do grafo unificado pedido. Transmitir tokens/eventos; não necessário para um endpoint que retorna o resultado completo.

### Saída estruturada do roteador

- **Decision**: Usar `withStructuredOutput` com schema Zod que exige `route` da enumeração de estratégias e `reason` não vazia; incluir no prompt uma tabela com critério de escolha para cada rota. Validar o resultado antes de seguir a aresta condicional.
- **Rationale**: A saída estruturada evita interpretar texto livre como destino de nó; Zod mantém o contrato explícito mesmo que o provedor retorne dado inválido. A documentação oficial suporta schemas Zod e saída estruturada no nível do modelo.
- **Metrics**: The automatic router call is included in `llmCalls`, reported prompt tokens, and graph duration; an override makes no router call. Reuse the repository's `includeRaw` plus `inputTokensFromMessage` pattern when token usage is available.
- **Alternatives considered**: Extrair um nome de estratégia de texto livre; rejeitado por ser ambíguo e propenso a encaminhamento inválido. Instalar dependência ou trocar provedor; desnecessário, pois o projeto já usa `BaseChatModel` e `ChatOpenAI`.

### Terceira estratégia

- **Decision**: Para este plano, as três rotas são `react`, `plan-and-execute` e `reflect:react`.
- **Rationale**: São duas estratégias base existentes mais o wrapper de reflexão aplicado à estratégia ReAct, que já é o default do chat. O código não registra uma terceira estratégia independente; essa opção exige menos implementação e mantém uma variante refletida demonstrável como nó.
- **Alternatives considered**: Tratar `reflect` como estratégia independente sem estratégia base; não corresponde ao contrato de `withReflection`. Usar `reflect:plan-and-execute`; menos consistente com o default atual. Registrar ambos os wrappers refletidos; excederia os três nós solicitados.
- **Assumption to confirm**: Se a terceira rota pretendida for outra, ajustar enumeração, tabela, contrato e testes antes da implementação.

### Override e compatibilidade de chat

- **Decision**: Um `strategy` explícito passa pelo nó router sem chamada ao modelo; esse nó registra evento `route` com `source: "override"` e o destino escolhido. Sem `strategy`, o router usa a saída estruturada e registra `source: "automatic"`.
- **Rationale**: O override é determinístico e não deve ser apresentado como decisão automática; evitar chamada desnecessária reduz latência, custo e incerteza.
- **Alternatives considered**: Executar o modelo mesmo quando existe override; rejeitado porque a previsão do modelo não deve competir com a escolha explícita.
- **Compatibility**: Preservar `reflect` e `includeTrace`. `reflect: true` continua aplicando o wrapper à estratégia selecionada, mas não duplica o wrapper para `reflect:react`.

### Eventos e identificação de nó

- **Decision**: Tornar `node` obrigatório em todo tipo de `TraceEventDraft` e associar o evento ao nó do grafo que o emite. Acrescentar um evento de contexto e um evento `route`; o nó de resposta emite o evento final `answer`.
- **Rationale**: A união discriminada atual e o sequenciador oferecem um ponto central para tipar e ordenar eventos. A documentação do LangGraph também expõe o nome do nó nos updates de streaming, mas o trace agregado existente não precisa adotar streaming.
- **Alternatives considered**: Derivar `node` posteriormente por heurística; rejeitado porque eventos como `thought` e `observation` podem existir em mais de uma estratégia. Usar streaming público; rejeitado por mudar o comportamento síncrono do chat.
- **Privacy**: `reason` contém justificativa operacional concisa, não o raciocínio interno completo do modelo.

### Testes

- **Decision**: Usar router/model fakes e estratégias fake, cobrindo cada destino, saída estruturada inválida, override sem chamada ao router, `node` em todos os eventos e fluxo até resposta. Estender testes do serviço e do endpoint.
- **Rationale**: Mantém a suíte determinística, local e independente de OpenRouter, credenciais e rede externa.
- **Alternatives considered**: Testes que chamem o modelo real; rejeitados por custo, instabilidade e exigência de segredo. Testes apenas da resposta HTTP; insuficientes para provar topologia e atribuição de nó.

## Referências

- [LangGraph Graph API (JavaScript)](https://docs.langchain.com/oss/javascript/langgraph/graph-api) — estado compartilhado, nós, arestas condicionais e término.
- [LangChain Structured Output (JavaScript)](https://docs.langchain.com/oss/javascript/langchain/structured-output) — schemas estruturados e validação.
- [Integração ChatOpenAI](https://docs.langchain.com/oss/javascript/integrations/chat/openai) — `withStructuredOutput`.
- [LangGraph Streaming (JavaScript)](https://docs.langchain.com/oss/javascript/langgraph/streaming) — metadata de nó em updates e streams; consultado para comparar com o trace agregado existente.

## Questões pendentes

Nenhuma questão técnica bloqueia o desenho. A identidade da terceira rota é uma suposição de produto explicitada acima, necessária porque o código existente só registra duas estratégias base.
