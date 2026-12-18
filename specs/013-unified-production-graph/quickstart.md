# Quickstart: Unified Production Graph

## Pré-requisitos

- Node.js 24 e dependências do projeto instaladas.
- Para testes: nenhuma credencial de modelo ou serviço externo é necessária.
- Para chamada real ao endpoint: configuração do provedor conforme `.env.example`, carregada pelo comando de desenvolvimento. Não leia nem versione `.env`.

## Validar comportamento determinístico

Os testes do grafo usam router fake com respostas estruturadas e estratégias fake; assim, não fazem chamadas ao OpenRouter:

```sh
node --import tsx --test \
  src/agents/production-graph.test.ts \
  src/services/chat-service.test.ts \
  src/http/server.test.ts
```

Verifique nos testes:

1. A seleção automática encaminha para cada rota prevista pela tabela e mantém `route` e `reason`.
2. Um `strategy` válido segue a rota pedida, registra `source: "override"` e não chama o modelo roteador.
3. Uma rota desconhecida ou saída estruturada inválida falha explicitamente sem fallback.
4. Todos os eventos, inclusive os de estratégia, possuem `node`; a sequência é crescente.
5. O nó `response` produz a resposta final e o endpoint só inclui o trace quando `includeTrace` é verdadeiro.

Depois, executar os gates do repositório:

```sh
npm test
npm run typecheck
```

## Chamada HTTP opcional

Com `npm run dev` em execução e o provedor configurado:

```sh
curl -sS -X POST http://localhost:3000/chat \
  -H 'content-type: application/json' \
  -d '{"userId":"operator-1","message":"Investigue os alertas ativos","includeTrace":true}'
```

Resultado esperado: status `200`, `answer`, métricas existentes e um trace contendo um evento `route` e o campo `node` em todos os eventos.

Para testar override:

```sh
curl -sS -X POST http://localhost:3000/chat \
  -H 'content-type: application/json' \
  -d '{"userId":"operator-1","message":"Liste os alertas ativos","strategy":"react","includeTrace":true}'
```

Resultado esperado: o evento de encaminhamento identifica `route: "react"` e `source: "override"`; a decisão não depende do modelo roteador. Valores fora de `react`, `plan-and-execute` e `reflect:react` devem resultar em `422`.
