# Contrato HTTP e de Ambiente: Resiliência de Modelo

## Configuração de ambiente (`.env.example`)

```dotenv
OPENROUTER_API_KEY=
OPENROUTER_MODEL=
OPENROUTER_MODEL_FALLBACK=
```

- As três variáveis são obrigatórias e devem conter texto não vazio após `trim`.
- A ausência ou valor em branco de `OPENROUTER_MODEL_FALLBACK` falha na validação Zod da configuração de modelo.

## Solicitação `POST /chat`

O corpo de entrada de `POST /chat` permanece inalterado:

```json
{
  "userId": "operator-1",
  "message": "Investigue os alertas ativos",
  "strategy": "react",
  "reflect": false,
  "includeTrace": true
}
```

## Resposta de sucesso (`200 OK`)

`metrics` passa a incluir `modelUsed`. `trace` permanece omitido por padrão e é retornado apenas quando `includeTrace: true`.

### Cenário A: Atendimento concluído pelo modelo primário (direto ou após retry)

```json
{
  "conversationId": "conversation-id",
  "answer": "Há dois alertas críticos ativos no serviço de pagamentos.",
  "metrics": {
    "llmCalls": 2,
    "latencySeconds": 0.842,
    "historyMessages": 0,
    "promptTokens": 145,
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

*(Nenhum evento `fallback` é emitido no `trace` quando o modelo primário responde na tentativa inicial ou em retry.)*

### Cenário B: Atendimento concluído com acionamento do modelo reserva (`includeTrace: true`)

```json
{
  "conversationId": "conversation-id",
  "answer": "Há dois alertas críticos ativos no serviço de pagamentos.",
  "metrics": {
    "llmCalls": 2,
    "latencySeconds": 2.415,
    "historyMessages": 0,
    "promptTokens": 145,
    "modelUsed": "anthropic/claude-3.5-haiku",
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
      "type": "context",
      "node": "context",
      "contextBreakdown": {
        "instructions": 33,
        "memories": 0,
        "history": 0,
        "userMessage": 8
      }
    },
    {
      "sequence": 2,
      "type": "fallback",
      "node": "router",
      "fromModel": "openai/gpt-4o-mini",
      "toModel": "anthropic/claude-3.5-haiku",
      "reason": "Falha no modelo primário após novas tentativas; modelo reserva acionado."
    },
    {
      "sequence": 3,
      "type": "route",
      "node": "router",
      "route": "react",
      "reason": "Consulta operacional direta sobre alertas ativos.",
      "source": "automatic"
    },
    {
      "sequence": 4,
      "type": "answer",
      "node": "response",
      "content": "Há dois alertas críticos ativos no serviço de pagamentos."
    }
  ]
}
```

## Respostas de erro

Quando tanto o modelo primário (após novas tentativas) quanto o modelo reserva falham em qualquer etapa síncrona do turno (sumarização, roteador, estratégia ou reflexão), `POST /chat` retorna `503 Service Unavailable`:

```json
{
  "error": {
    "code": "MODEL_UNAVAILABLE",
    "message": "Language model is temporarily unavailable"
  }
}
```

Garantias de erro:
- Nenhum segredo (`OPENROUTER_API_KEY`), stack trace ou payload bruto do provedor é incluído no corpo HTTP.
- Nenhuma mensagem parcial do assistente é adicionada ao histórico da conversa quando o turno falha com `503`.
- Demais códigos permanecem inalterados: `400` (corpo inválido), `404` (conversa inexistente), `422` (estratégia desconhecida), `503` (`MEMORY_UNAVAILABLE` e `CONVERSATION_SUMMARY_UNAVAILABLE` para falhas próprias dessas dependências), `504` (`CHAT_TIMEOUT`) e `500` (`INTERNAL_ERROR` para falhas internas inesperadas não causadas por indisponibilidade do modelo).
