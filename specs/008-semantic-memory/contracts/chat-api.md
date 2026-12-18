# Contrato HTTP: Chat e Memória Semântica

## Registrar uma memória

`POST /memories` recebe JSON:

```json
{
  "userId": "user-123",
  "fact": "Prefere os alertas críticos primeiro"
}
```

- `userId`: obrigatório; string não vazia após trim.
- `fact`: obrigatório; string não vazia após trim.

Quando uma nova memória é criada, responde com status `201` e
`{"remembered":true}`. Se o fato for uma duplicata semântica, responde com status
`200` e `{"remembered":false}`.

Body inválido responde com status `400` e uma lista `issues`. Falhas ao gravar
memórias respondem com status `503` e o erro `MEMORY_UNAVAILABLE`; detalhes
internos não são incluídos.

## Solicitação

`POST /chat` recebe JSON:

```json
{
  "message": "Investigue a falha no serviço",
  "userId": "user-123",
  "conversationId": "optional-conversation-id",
  "strategy": "react",
  "reflect": false,
  "includeTrace": false
}
```

- `message`: obrigatório; string não vazia após trim.
- `userId`: obrigatório; string não vazia após trim. Delimita as lembranças que podem ser consideradas.
- `conversationId`: opcional; identificador de uma conversa existente.
- `strategy`: opcional; nome da estratégia registrada, padrão `react`.
- `reflect`: opcional; booleano, padrão `false`.
- `includeTrace`: opcional; booleano, padrão `false`.

O sistema não cria nem valida contas a partir de `userId`; o chamador deve fornecer o identificador do usuário correto.

## Resposta de sucesso

Status `200`. O corpo de resposta existente permanece inalterado; `userId` e fatos recuperados não são ecoados:

```json
{
  "conversationId": "conversation-id",
  "answer": "Resposta concisa",
  "metrics": {
    "llmCalls": 1,
    "latencySeconds": 1.234,
    "historyMessages": 0
  }
}
```

O prompt da estratégia inclui até três fatos do usuário da solicitação com similaridade `>= 0.3`. Quando nenhum fato atende ao limiar, a solicitação prossegue sem seção de memória.

## Respostas de erro

### Body inválido

Status `400`; `issues` identifica falhas de validação, incluindo `userId` ausente, vazio ou de tipo incorreto. Nenhuma recuperação ou estratégia é executada.

### Estratégia desconhecida

Status `422`, preservando o formato de erro existente.

### Falha ao consultar memória

Status `503`:

```json
{
  "error": {
    "code": "MEMORY_UNAVAILABLE",
    "message": "Memory is temporarily unavailable"
  }
}
```

Nenhuma estratégia é executada quando o recall falha. A resposta não contém conteúdo interno da exceção, fato ou embedding.

### Outros erros

Timeouts e falhas inesperadas preservam os códigos e formatos já definidos pelo contrato atual de `/chat`.

## Operações internas

`recall` e `forget` permanecem métodos internos do contrato `MemoryStore`.
