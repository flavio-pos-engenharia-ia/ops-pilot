# Contrato HTTP: Métricas de Chat

## Endpoint

`POST /chat` mantém o corpo de requisição e os códigos de resposta existentes. Em uma resposta `200`, `metrics` conserva seus campos atuais e inclui os campos abaixo.

## Campos adicionados

| Campo | Tipo JSON | Significado |
|-------|-----------|-------------|
| `metrics.promptTokens` | inteiro não negativo ou `null` | Soma do uso real de entrada reportado por todas as chamadas do modelo que contribuíram para gerar ou revisar a resposta. Se qualquer chamada não reportar um inteiro válido, é `null`. |
| `metrics.contextBreakdown` | objeto | Estimativas inteiras não negativas para `instructions`, `memories`, `history` e `userMessage`; fonte ausente equivale a zero. |

`promptTokens` nunca é preenchido pela estimativa por caracteres. Os valores do detalhamento são estimativas e não precisam somar o uso real.

## Exemplo de resposta

```json
{
  "conversationId": "conversation-id",
  "answer": "There are no active alerts.",
  "metrics": {
    "llmCalls": 1,
    "latencySeconds": 0.42,
    "historyMessages": 0,
    "promptTokens": 84,
    "contextBreakdown": {
      "instructions": 28,
      "memories": 0,
      "history": 0,
      "userMessage": 13
    }
  }
}
```

Quando pelo menos uma chamada contribuinte não reportar uso real, a resposta conserva a mesma estrutura e usa `"promptTokens": null`.

## Compatibilidade

- Campos existentes e o comportamento de `includeTrace` não mudam.
- Clientes que ignoram campos adicionais continuam compatíveis.
- A CLI de conversa longa valida o formato de resposta antes de usar `conversationId` e métricas.
