# Contrato HTTP: Unified Production Graph

## Solicitação

O endpoint existente `POST /chat` mantém seus campos atuais e aceita um `strategy` opcional:

```json
{
  "userId": "operator-1",
  "message": "Investigue os alertas ativos",
  "strategy": "plan-and-execute",
  "includeTrace": true
}
```

Campos relevantes:

| Campo | Obrigatório | Regra |
|---|---:|---|
| `userId` | Sim | String não vazia após trim, conforme o contrato atual. |
| `message` | Sim | String não vazia após trim, conforme o contrato atual. |
| `strategy` | Não | Um de `react`, `plan-and-execute` ou `reflect:react`. Quando fornecido, substitui a escolha automática. |
| `reflect` | Não | Booleano legado preservado; `true` aplica reflexão à estratégia selecionada, sem aplicar o wrapper uma segunda vez a `reflect:react`. |
| `includeTrace` | Não | Booleano atual; padrão `false`. |

Sem `strategy`, o grafo seleciona uma das três rotas usando a tabela de critérios. Com override válido, a estratégia indicada é usada sem chamada ao modelo de roteamento. Uma estratégia não suportada continua resultando no erro explícito `422` do endpoint.

## Resposta de sucesso

Status `200`. Campos atuais de resposta, incluindo `answer`, `conversationId` e `metrics`, não mudam. `metrics.llmCalls` e `metrics.promptTokens` incluem o roteador automático quando executado; o override não chama o modelo roteador. `trace` permanece omitido por padrão. Quando `includeTrace` for `true`, eventos incluem `node` e `sequence`.

Exemplo abreviado:

```json
{
  "conversationId": "conversation-id",
  "answer": "Há dois alertas ativos...",
  "metrics": {
    "llmCalls": 2,
    "latencySeconds": 1.234,
    "historyMessages": 0,
    "promptTokens": 120,
    "contextBreakdown": {
      "instructions": 10,
      "memories": 0,
      "history": 0,
      "userMessage": 8
    }
  },
  "trace": [
    {
      "sequence": 1,
      "type": "context",
      "node": "context",
      "contextBreakdown": {
        "instructions": 10,
        "memories": 0,
        "history": 0,
        "userMessage": 8
      }
    },
    {
      "sequence": 2,
      "type": "route",
      "node": "router",
      "route": "plan-and-execute",
      "reason": "O pedido exige várias etapas relacionadas.",
      "source": "automatic"
    },
    {
      "sequence": 3,
      "type": "answer",
      "node": "response",
      "content": "Há dois alertas ativos..."
    }
  ]
}
```

Os eventos de estratégia mantêm seus campos discriminados atuais, acrescidos do campo `node`. A justificativa do roteador é um resumo operacional, não uma transcrição de raciocínio interno.

Com override, o evento mantém o tipo `route` e registra `source: "override"` e a estratégia pedida:

```json
{
  "sequence": 2,
  "type": "route",
  "node": "router",
  "route": "react",
  "reason": "Estratégia explicitamente solicitada pelo cliente.",
  "source": "override"
}
```

## Erros

Os erros atuais continuam com seus status e formatos: corpo inválido `400`, estratégia desconhecida `422`, timeout `504`, indisponibilidade de dependências `503` e falha inesperada `500`. Saída estruturada inválida do roteador é erro de execução, nunca uma seleção silenciosa por default.
