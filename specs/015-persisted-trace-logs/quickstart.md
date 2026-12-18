# Quickstart: Trace Persistido e Logs Estruturados

## Pré-requisitos

- Node.js 24 LTS e dependências instaladas (`npm install`).
- Para os testes automatizados: nenhuma conexão externa ou credencial do OpenRouter é necessária (armazenamento SQLite `:memory:` / arquivos temporários e modelos fake determinísticos).
- Para execução manual (`npm run dev`): variáveis configuradas no `.env` local conforme `.env.example` (nunca ler nem versionar `.env`).

## 1. Validar os cenários determinísticos por testes

Executar os testes focados do logger JSON, da store SQLite de requisições/traces, dos serviços e dos endpoints HTTP:

```sh
node --import tsx --test \
  src/obs/logger.test.ts \
  src/store/sqlite-request-trace-store.test.ts \
  src/services/request-service.test.ts \
  src/services/chat-service.test.ts \
  src/services/chat-service.persistence.test.ts \
  src/http/server.test.ts
```

Resultados esperados nos cenários validados:
1. **Correlação em `POST /chat`**: toda resposta `200` contém `requestId` no corpo e o mesmo valor exato no cabeçalho `X-Request-Id` (`X-Request-id`), enquanto respostas de erro de `/chat` (`400`, `404`, `422`, `500`, `503`, `504`) também expõem `X-Request-Id` sem alterar seus payloads de erro ([contracts/requests-and-trace-api.md](./contracts/requests-and-trace-api.md)).
2. **Persistência atômica em SQLite**: `SqliteRequestTraceStore` grava `requests` (métricas completas, preservando `null` vs `0`) e `trace_events` (`sequence`, `node`, `type`, `payload`) de forma transacional e mantém todos os dados após fechar e reabrir o banco ([data-model.md](./data-model.md)).
3. **Logs NDJSON apenas com metadados**: `src/obs/logger.ts` emite exatamente 1 linha JSON válida por evento de trace contendo apenas `timestamp`, `requestId`, `conversationId`, `sequence`, `node` e `type`, sem incluir textos de mensagens, respostas, pensamentos, planos ou argumentos/resultados de tools.
4. **Auditoria em `GET /requests/:id`**: retorna `200` com o registro completo de métricas e o `trace` ordenado por `sequence ASC` (mesmo quando `POST /chat` foi chamado com `includeTrace: false`), e retorna `404` (`REQUEST_NOT_FOUND`) para identificadores inexistentes ou requisições de chat que falharam.

## 2. Executar os gates obrigatórios do projeto

```sh
npm test
npm run typecheck
```

Ambos os comandos devem terminar com código de saída `0`.

## 3. Verificação manual ponta a ponta (opcional)

Com o servidor local em execução (`npm run dev`):

1. Enviar uma mensagem sem `includeTrace` e inspecionar cabeçalhos e corpo:

```sh
curl -i -sS -X POST http://localhost:3000/chat \
  -H 'content-type: application/json' \
  -d '{"userId":"operator-1","message":"Liste os alertas ativos"}'
```

- Confirmar que o cabeçalho `X-Request-Id` coincide com o campo `requestId` do JSON retornado.
- Confirmar no terminal do servidor a emissão de 1 linha JSON por evento contendo apenas metadados (`timestamp`, `requestId`, `conversationId`, `sequence`, `node`, `type`).

2. Consultar o registro persistido e o trace ordenado usando o `<REQUEST_ID>` obtido:

```sh
curl -sS http://localhost:3000/requests/<REQUEST_ID>
```

- Confirmar status `200`, `metrics` equivalentes às retornadas no `/chat` e `trace` completo ordenado de `sequence: 1` até `N`.

3. Consultar um identificador inexistente:

```sh
curl -i -sS http://localhost:3000/requests/inexistente
```

- Confirmar status `404` com `{ "error": { "code": "REQUEST_NOT_FOUND", "message": "Request not found" } }`.
