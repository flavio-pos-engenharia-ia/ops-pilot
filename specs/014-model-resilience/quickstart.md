# Quickstart: Resiliência de Modelo

## Pré-requisitos

- Node.js 24 LTS e dependências instaladas (`npm install`).
- Para a suíte automatizada: nenhuma chave ou conexão com o OpenRouter é necessária (os testes usam modelos fake determinísticos).
- Para execução manual do servidor (`npm run dev`): definir `OPENROUTER_API_KEY`, `OPENROUTER_MODEL` e `OPENROUTER_MODEL_FALLBACK` no arquivo `.env` local tomando `.env.example` como referência (nunca ler nem versionar `.env`).

## 1. Validar comportamento determinístico nos testes

Executar os testes focados de fábrica de modelo, trace, grafo, serviço de chat e servidor HTTP:

```sh
node --import tsx --test \
  src/agents/model.test.ts \
  src/agents/trace.test.ts \
  src/agents/production-graph.test.ts \
  src/services/chat-service.test.ts \
  src/http/server.test.ts
```

Resultados esperados nos cenários validados:
1. **Validação de ambiente**: ausência ou valor em branco de `OPENROUTER_MODEL_FALLBACK` falha explicitamente com `ZodError` ([data-model.md](./data-model.md)).
2. **Recuperação por retry no primário**: uma falha transitória inicial no primário seguida de sucesso na nova tentativa não aciona o reserva, não emite evento `fallback` e mantém `metrics.modelUsed` igual ao modelo primário.
3. **Acionamento do reserva (`fallback`)**: esgotadas as tentativas do primário, o modelo reserva assume a chamada, `metrics.modelUsed` passa a reportar `OPENROUTER_MODEL_FALLBACK` e o `trace` (quando `includeTrace: true`) inclui o evento `type: "fallback"` com `node`, `fromModel`, `toModel` e `reason` sanitizado ([contracts/chat-api.md](./contracts/chat-api.md)).
4. **Indisponibilidade total (`503`)**: quando tanto o primário quanto o reserva falham, `POST /chat` responde `503` com `error.code = "MODEL_UNAVAILABLE"`, sem expor detalhes internos ou chaves e sem gravar resposta parcial do assistente.

## 2. Executar gates obrigatórios do repositório

```sh
npm test
npm run typecheck
```

Ambos os comandos devem encerrar com código `0`.

## 3. Verificação HTTP manual opcional

Com `npm run dev` ativo e `OPENROUTER_MODEL` / `OPENROUTER_MODEL_FALLBACK` configurados localmente:

```sh
curl -sS -X POST http://localhost:3000/chat \
  -H 'content-type: application/json' \
  -d '{"userId":"operator-1","message":"Liste os alertas ativos","includeTrace":true}'
```

- Em operação normal do primário: status `200`, `metrics.modelUsed` igual a `OPENROUTER_MODEL` e ausência de eventos `fallback` em `trace`.
- Se `OPENROUTER_MODEL` falhar após retry e `OPENROUTER_MODEL_FALLBACK` responder: status `200`, `metrics.modelUsed` igual a `OPENROUTER_MODEL_FALLBACK` e presença de evento `fallback` em `trace`.
- Se ambos estiverem indisponíveis: status `503` com código `MODEL_UNAVAILABLE`.
