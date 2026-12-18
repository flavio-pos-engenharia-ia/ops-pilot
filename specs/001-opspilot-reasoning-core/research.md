# Pesquisa técnica: Núcleo de raciocínio do OpsPilot

## Decisões

### Modelo e OpenRouter

- **Decisão**: concentrar a criação do `ChatOpenAI` em uma única fábrica. Configurar `OPENROUTER_API_KEY`, `OPENROUTER_MODEL`, temperatura zero e `configuration.baseURL` como `https://openrouter.ai/api/v1`.
- **Justificativa**: a integração `ChatOpenAI` aceita URL base customizada; OpenRouter documenta compatibilidade com o SDK OpenAI usando essa URL, API key e identificador do modelo.
- **Alternativa considerada**: chamar o SDK OpenAI diretamente. Não escolhida porque o projeto já depende de `@langchain/openai` e precisa compartilhar o modelo entre agentes e ferramentas.
- **Condição**: o modelo configurado deve oferecer suporte a chamadas de ferramentas, necessárias pelas estratégias.
- **Referências**: [ChatOpenAI — URLs customizadas](https://docs.langchain.com/oss/javascript/integrations/chat/openai), [OpenRouter — OpenAI SDK](https://openrouter.ai/docs/guides/community/openai-sdk).

### ReAct e Plan-and-Execute

- **Decisão ReAct**: usar `createReactAgent` do export público `@langchain/langgraph/prebuilt`, disponível na versão `1.7.5` instalada e correspondente ao requisito explícito.
- **Ressalva**: a API está marcada como obsoleta no LangGraph v1; a documentação recomenda `createAgent` do pacote `langchain`. Isolar o uso em `react.ts` facilita uma migração futura. Não adicionar `langchain` agora, pois isso mudaria a API solicitada e adicionaria dependência.
- **Decisão Plan-and-Execute**: montar um `StateGraph` próprio com estado validado, nós de planejamento, execução e replanejamento, e roteamento condicional para encerrar quando não houver passos.
- **Justificativa**: o Graph API documenta estado compartilhado, nós, arestas condicionais e término explícito, adequados ao ciclo de um passo por vez.
- **Referências**: [createReactAgent](https://langchain-ai.github.io/langgraphjs/reference/functions/langgraph.prebuilt.createReactAgent.html), [migração LangGraph v1](https://docs.langchain.com/oss/javascript/migrate/langgraph-v1), [Graph API](https://docs.langchain.com/oss/javascript/langgraph/graph-api).

### Saída estruturada, métricas e trace

- **Decisão**: validar saídas estruturadas de planner/replanner com Zod; registrar chamadas ao modelo por callbacks por execução e eventos de ferramentas por callbacks/atualizações do grafo.
- **Métricas**: contar cada início de chamada a um modelo, incluindo planner e replanner; ferramentas não incrementam `llmCalls`. Medir `latencyMs` com relógio monotônico para a execução completa.
- **Trace**: manter sequência ordenada dos eventos aplicáveis. `thought` contém somente um resumo operacional voltado ao usuário, nunca raciocínio interno bruto.
- **Justificativa**: `BaseCallbackHandler` expõe eventos de início de chat model/LLM e início/fim de ferramenta; `ChatOpenAI` suporta saída estruturada.
- **Referências**: [BaseCallbackHandler](https://reference.langchain.com/javascript/langchain-core/callbacks/base/BaseCallbackHandler), [Structured output](https://docs.langchain.com/oss/javascript/langchain/structured-output).

### MySQL, Sequelize e seed

- **Decisão**: manter `mysql2` como driver do dialeto MySQL do Sequelize v6 e `DATABASE_URL` para a persistência definitiva do projeto. Nesta etapa, o runtime da arena usa `data/opspilot.json` por decisão explícita de escopo.
- **Justificativa**: Sequelize v6 documenta `mysql2` como seu conector para MySQL; ambos permanecem no manifesto.
- **Seed MySQL**: gravar fixtures lidos do JSON em uma transação gerenciada; usar chaves estáveis e `upsert` para repetição idempotente. Não truncar tabelas nem usar sincronização destrutiva. Restringir a execução ao banco de desenvolvimento e mantê-la pendente até haver configuração.
- **Seed JSON**: usar o arquivo como fonte de dados do runtime temporário; validar com Zod, persistir mutações atomicamente e preservar incidentes existentes.
- **Testes**: carregar os mesmos fixtures JSON em instâncias isoladas do store em memória; testes unitários não conectam ao MySQL nem à rede.
- **Referências**: [Dialetos Sequelize v6](https://sequelize.org/docs/v6/other-topics/dialect-specific-things/), [Transações Sequelize v6](https://sequelize.org/docs/v6/other-topics/transactions/), [Getting Started Sequelize v6](https://sequelize.org/docs/v6/getting-started/).

### Runtime e validação

- **Decisão**: manter Node.js 24, TypeScript ESM strict, Zod e `node:test` via `tsx`, conforme o manifesto e a constituição existentes.
- **Ambiente**: carregar variáveis no processo Node com `--env-file-if-exists=.env`, sem `dotenv`; não inspecionar `.env` durante desenvolvimento.
- **Validação**: validar argumentos CLI, configuração, argumentos das ferramentas e saídas estruturadas do modelo com Zod.
- **Referência**: [Node.js CLI: `--env-file`](https://nodejs.org/api/cli.html#--env-fileconfig).

### Limites da arena

- **Decisão**: `maxIterations` limita ciclos lógicos de estratégia, enquanto `llmCalls` conta cada chamada iniciada ao modelo. No ReAct, um ciclo é uma decisão do modelo; no Plan-and-Execute, é um passo executado seguido de replanejamento. A chamada inicial do planner não consome um ciclo.
- **Ressalva de implementação**: o limite de recursão do LangGraph conta supersteps do grafo, não os ciclos lógicos definidos pelo contrato. O adapter precisa traduzir o limite explicitamente e testar os limites, sem depender de equivalência direta.
- **Arena**: nesta etapa, estratégias executam sequencialmente no arquivo JSON compartilhado; mutações persistem e afetam estratégias posteriores. A arena não cria snapshots nem restaura dados.
