# Contratos HTTP e de Logs: Trace Persistido e Logs Estruturados

## 1. Endpoint `POST /chat`

### Entrada

Corpo JSON inalterado em relação ao contrato vigente:

```json
{
  "userId": "operator-1",
  "message": "Liste os alertas críticos ativos",
  "conversationId": "a7c2c13b-6c4e-46f0-9c74-96f95f97d318",
  "strategy": "react",
  "reflect": false,
  "includeTrace": false
}
```

### Cabeçalhos de resposta (sucesso e erro)

Toda resposta de `POST /chat` (`200`, `400`, `404`, `422`, `500`, `503`, `504`) inclui o cabeçalho HTTP:

```http
X-Request-Id: 6b8b4567-327b-423c-94b9-643c98695534
```

*(Conforme RFC 9110, nomes de cabeçalhos HTTP são insensíveis a maiúsculas/minúsculas, satisfazendo leituras por `X-Request-id`, `X-Request-Id` ou `x-request-id`.)*

### Resposta de sucesso (`200 OK`)

Inclui `requestId` no corpo JSON com exatamente o mesmo valor do cabeçalho `X-Request-Id`. `trace` continua omitido por padrão (`includeTrace: false`) e presente apenas quando `includeTrace: true`.

```json
{
  "requestId": "6b8b4567-327b-423c-94b9-643c98695534",
  "conversationId": "a7c2c13b-6c4e-46f0-9c74-96f95f97d318",
  "answer": "Há dois alertas críticos ativos em payments.",
  "metrics": {
    "llmCalls": 2,
    "latencySeconds": 0.412,
    "historyMessages": 0,
    "promptTokens": 128,
    "modelUsed": "openai/gpt-4o-mini",
    "contextBreakdown": {
      "instructions": 33,
      "memories": 0,
      "history": 0,
      "userMessage": 8
    }
  }
}
```

### Respostas de erro em `POST /chat`

Os payloads JSON de erro permanecem inalterados (`400` `{ issues }`; `404`, `422`, `500`, `503`, `504` `{ error: { code, message } }`), acrescidos de:
- Cabeçalho `X-Request-Id` presente na resposta HTTP.
- Caso `RequestTraceStore.save` falhe inesperadamente ao finalizar o turno, retorna `503 Service Unavailable`:

```json
{
  "error": {
    "code": "REQUEST_TRACE_UNAVAILABLE",
    "message": "Request trace is temporarily unavailable"
  }
}
```

---

## 2. Endpoint `GET /requests/:id`

### Parâmetros de rota

| Parâmetro | Tipo | Validação |
|---|---|---|
| `id` | `string` | Validado com Zod (`z.string().trim().min(1)`). |

### Resposta de sucesso (`200 OK`)

Retorna o registro completo persistido da requisição e todos os seus eventos de trace ordenados de forma estritamente crescente por `sequence` (`1..N`), inclusive quando a chamada original a `POST /chat` usou `includeTrace: false`:

```json
{
  "requestId": "6b8b4567-327b-423c-94b9-643c98695534",
  "conversationId": "a7c2c13b-6c4e-46f0-9c74-96f95f97d318",
  "userId": "operator-1",
  "route": "react",
  "status": "ok",
  "createdAt": "2026-12-17T04:55:00.123Z",
  "metrics": {
    "llmCalls": 2,
    "latencySeconds": 0.412,
    "historyMessages": 0,
    "promptTokens": 128,
    "modelUsed": "openai/gpt-4o-mini",
    "contextBreakdown": {
      "instructions": 33,
      "memories": 0,
      "history": 0,
      "userMessage": 8
    }
  },
  "trace": [
    {
      "sequence": 1,
      "node": "context",
      "type": "context",
      "contextBreakdown": {
        "instructions": 33,
        "memories": 0,
        "history": 0,
        "userMessage": 8
      }
    },
    {
      "sequence": 2,
      "node": "router",
      "type": "route",
      "route": "react",
      "reason": "Consulta operacional direta sobre alertas ativos.",
      "source": "automatic"
    },
    {
      "sequence": 3,
      "node": "react",
      "type": "thought",
      "content": "O agente selecionou ferramentas para avançar a solicitação."
    },
    {
      "sequence": 4,
      "node": "react",
      "type": "action",
      "action": {
        "tool": "list_alerts",
        "args": {
          "status": "firing"
        }
      }
    },
    {
      "sequence": 5,
      "node": "react",
      "type": "observation",
      "observation": {
        "tool": "list_alerts",
        "result": "[{\"id\":1,\"severity\":\"critical\",\"title\":\"Timeout no gateway\"}]"
      }
    },
    {
      "sequence": 6,
      "node": "response",
      "type": "answer",
      "content": "Há dois alertas críticos ativos em payments."
    }
  ]
}
```

### Respostas de erro em `GET /requests/:id`

- **`400 Bad Request`** — parâmetro `:id` vazio ou composto apenas por espaços em branco (ex.: `/requests/%20`):

```json
{
  "issues": [
    {
      "code": "too_small",
      "path": ["id"],
      "message": "..."
    }
  ]
}
```

- **`404 Not Found`** — `requestId` inexistente ou originado de uma chamada a `/chat` que falhou antes de concluir o turno:

```json
{
  "error": {
    "code": "REQUEST_NOT_FOUND",
    "message": "Request not found"
  }
}
```

- **`503 Service Unavailable`** — falha inesperada ao consultar o armazenamento de traces:

```json
{
  "error": {
    "code": "REQUEST_TRACE_UNAVAILABLE",
    "message": "Request trace is temporarily unavailable"
  }
}
```

---

## 3. Contrato de Logs JSON (`src/obs/logger.ts`)

Formato: **NDJSON / JSON Lines** — exatamente **1 linha JSON válida por evento de trace**, terminada por quebra de linha (`\n`), ordenada por `sequence` crescente e restrita a metadados:

```json
{"timestamp":"2026-12-17T04:55:00.123Z","requestId":"6b8b4567-327b-423c-94b9-643c98695534","conversationId":"a7c2c13b-6c4e-46f0-9c74-96f95f97d318","sequence":1,"node":"context","type":"context"}
{"timestamp":"2026-12-17T04:55:00.123Z","requestId":"6b8b4567-327b-423c-94b9-643c98695534","conversationId":"a7c2c13b-6c4e-46f0-9c74-96f95f97d318","sequence":2,"node":"router","type":"route"}
{"timestamp":"2026-12-17T04:55:00.123Z","requestId":"6b8b4567-327b-423c-94b9-643c98695534","conversationId":"a7c2c13b-6c4e-46f0-9c74-96f95f97d318","sequence":3,"node":"react","type":"thought"}
{"timestamp":"2026-12-17T04:55:00.123Z","requestId":"6b8b4567-327b-423c-94b9-643c98695534","conversationId":"a7c2c13b-6c4e-46f0-9c74-96f95f97d318","sequence":4,"node":"react","type":"action"}
{"timestamp":"2026-12-17T04:55:00.123Z","requestId":"6b8b4567-327b-423c-94b9-643c98695534","conversationId":"a7c2c13b-6c4e-46f0-9c74-96f95f97d318","sequence":5,"node":"react","type":"observation"}
{"timestamp":"2026-12-17T04:55:00.123Z","requestId":"6b8b4567-327b-423c-94b9-643c98695534","conversationId":"a7c2c13b-6c4e-46f0-9c74-96f95f97d318","sequence":6,"node":"response","type":"answer"}
```

Garantias do logger:
- Campos permitidos: `timestamp`, `requestId`, `conversationId` (opcional), `sequence`, `node`, `type`.
- Campos proibidos: `content`, `action`, `observation`, `steps`, `reason`, `route`, `fromModel`, `toModel`, `contextBreakdown`, `messageCount`, mensagens do usuário, resumos ou segredos.
