# Research: Consulta de Status de Provedores Externos

## Decisões

### Fontes de status

- **Decisão**: Consultar exclusivamente os endpoints públicos fornecidos na spec:
  GitHub `https://www.githubstatus.com/api/v2/status.json` e Cloudflare
  `https://www.cloudflarestatus.com/api/v2/status.json`.
- **Racional**: A API pública de Statuspage expõe o indicador e a descrição do status geral.
  Uma leitura dos dois endpoints confirmou que ambos entregam esses campos sob `status`.
- **Alternativas consideradas**: Consultar componentes ou incidentes individuais; isso
  aumentaria o volume de dados e não atende ao retorno compacto solicitado.
- **Fontes**: [Atlassian Status API](https://status.atlassian.com/api),
  [resposta de status do GitHub](https://www.githubstatus.com/api/v2/status.json) e
  [resposta de status do Cloudflare](https://www.cloudflarestatus.com/api/v2/status.json).
  Os valores de status observados são dinâmicos; somente o formato é relevante para o
  contrato.

### HTTP e prazo de resposta

- **Decisão**: Usar o `fetch` global do Node.js 24 com um `AbortSignal.timeout(5000)` novo por
  tentativa.
- **Racional**: Node.js disponibiliza `fetch` como API global e `AbortSignal.timeout(delay)`
  como mecanismo nativo para encerrar uma operação após o prazo. Isso evita instalar uma
  dependência HTTP e satisfaz o limite solicitado.
- **Alternativas consideradas**: Cliente HTTP de terceiros ou timer/`AbortController`
  construído manualmente; ambos acrescentariam dependência ou lógica de cancelamento
  desnecessária.
- **Fonte**: [Documentação de globals do Node.js 24](https://nodejs.org/download/release/v24.15.0/docs/api/globals.html#static-method-abortsignaltimeoutdelay).

### Tool, schema e resultado

- **Decisão**: Manter a tool na composição atual de `src/agents/tools.ts`, com schema Zod,
  descrição para a ferramenta e `.describe()` no parâmetro. O callback retorna uma string
  para sucesso ou falha final.
- **Racional**: O projeto já usa `tool` de `@langchain/core/tools` com schemas Zod e callbacks
  que retornam strings ou JSON serializado. A documentação do LangChain define tools como
  funções com entradas e saídas e mostra schemas Zod e resultados string; o padrão local
  determina o import e a composição específicos.
- **Alternativas consideradas**: Criar um endpoint HTTP, persistir a observação ou introduzir
  um serviço dedicado; não há estado ou regra de domínio que justifique esses componentes.
- **Fontes**: [Documentação de tools do LangChain JS](https://docs.langchain.com/oss/javascript/langchain/tools),
  [referência de tools de `@langchain/core`](https://reference.langchain.com/javascript/langchain-core/tools/Tool),
  [Zod](https://zod.dev) e o padrão existente em `src/agents/tools.ts`.

### Retry e falhas

- **Decisão**: Aplicar no máximo uma nova tentativa somente para timeout, erro de rede ou
  resposta HTTP 5xx. Resposta HTTP malsucedida fora de 5xx e payload inválido encerram sem
  retry. Depois da falha final, devolver uma mensagem legível como observação da tool.
- **Racional**: Isso conserva o limite explícito da spec, evita retries ilimitados e impede que
  uma falha da fonte externa interrompa o agente.
- **Alternativas consideradas**: Repetir todas as falhas ou usar backoff configurável; o pedido
  não exige essas políticas e elas ampliariam o comportamento sem benefício necessário.
- **Fonte**: Política definida pelos requisitos FR-006 e FR-007 da
  [spec](./spec.md).

### Testabilidade

- **Decisão**: Injetar uma função compatível com `fetch` na composição/factory da tool; testes
  usam fake fetch e respostas `Response` locais.
- **Racional**: O fake pode fornecer respostas válidas, rejeições, timeouts e códigos HTTP sem
  rede. O teste verifica resultado e número de chamadas sem depender de disponibilidade
  externa.
- **Alternativas consideradas**: Testes que chamam páginas públicas reais; são instáveis e
  contradizem o requisito de não usar rede.
- **Fonte**: Requisito FR-009/FR-010 da [spec](./spec.md) e o runner `node:test` já adotado no
  projeto.

## Questões pendentes

Nenhuma. O formato de sucesso permanece limitado aos dois campos `indicator` e `description`;
os valores possíveis de indicador não são restringidos além de serem strings, pois o pedido
não define um enum para a resposta.
