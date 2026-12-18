# Contrato HTTP: API de Chat

## Solicitação

`POST /chat` recebe JSON:

```json
{
  "message": "Liste os alertas em firing",
  "strategy": "react",
  "reflect": false,
  "includeTrace": false
}
```

- `message`: obrigatório, string não vazia após trim.
- `strategy`: opcional, nome de uma estratégia base registrada; padrão `react`.
- `reflect`: opcional, booleano; padrão `false`.
- `includeTrace`: opcional, booleano; padrão `false`. Use `true` para incluir o trace para diagnóstico.
- Estratégias base registradas inicialmente: `react` e `plan-and-execute`.
- O serviço fornece `maxIterations: 8`; esse campo não é configurável pela solicitação HTTP.

## Resposta de sucesso

Status `200`:

```json
{
  "answer": "Há alertas em firing ...",
  "metrics": {
    "llmCalls": 1,
    "latencySeconds": 1.234
  }
}
```

Por padrão, a resposta contém somente `answer` e `metrics`. `latencySeconds` é a latência da execução em segundos; `llmCalls` mantém a quantidade de chamadas à LLM. `trace` é incluído somente quando a solicitação define `includeTrace: true`:

```json
{
  "answer": "Há alertas em firing ...",
  "metrics": {
    "llmCalls": 1,
    "latencySeconds": 1.234
  },
  "trace": []
}
```

A reflexão continua usando o wrapper existente e pode incluir eventos `critique` no trace e chamadas do crítico nas métricas. A resposta final é orientada a ser concisa; falhas em consultas externas devem ser informadas brevemente.

## Respostas de erro

### Body inválido

Status `400`. O campo `issues` contém os problemas de validação do Zod:

```json
{
  "issues": [
    {
      "code": "too_small",
      "path": ["message"],
      "message": "Too small: expected string to have >=1 characters"
    }
  ]
}
```

Nenhuma estratégia é executada. JSON sintaticamente inválido também resulta em `400` e um campo `issues` que identifica a falha de parsing.

### Estratégia desconhecida

Status `422`:

```json
{
  "error": {
    "code": "UNKNOWN_STRATEGY",
    "message": "Unknown strategy"
  }
}
```

### Timeout

Status `504` quando a execução completa, incluindo reflexão, não termina em 180 segundos:

```json
{
  "error": {
    "code": "CHAT_TIMEOUT",
    "message": "Chat execution timed out"
  }
}
```

### Falha inesperada

Status `500` com erro genérico, sem detalhes de execução ou segredos:

```json
{
  "error": {
    "code": "INTERNAL_ERROR",
    "message": "Internal server error"
  }
}
```
