# Quickstart: API de Chat

## Pré-requisitos

- Node.js 24 e dependências do projeto instaladas.
- Para uma chamada real, `OPENROUTER_API_KEY` e `OPENROUTER_MODEL` configurados no ambiente carregado pelo comando de desenvolvimento.
- O runtime usa as ferramentas e os dados JSON já existentes; MySQL não é necessário para executar a API nesta etapa.

## Iniciar o servidor

```sh
npm run dev
```

O servidor escuta na porta `3000` por padrão. `PORT`, quando fornecida, é validada na inicialização.

## Enviar uma solicitação

```sh
curl -sS -X POST http://localhost:3000/chat \
  -H 'content-type: application/json' \
  -d '{"message":"Liste os alertas em firing"}'
```

Resultado esperado: status `200` com `answer` e `metrics` (`llmCalls` e `latencySeconds`). O trace é omitido por padrão; `react` e `reflect: false` são usados por padrão.

Selecione uma estratégia registrada e peça reflexão explicitamente:

```sh
curl -sS -X POST http://localhost:3000/chat \
  -H 'content-type: application/json' \
  -d '{"message":"Investigue os alertas ativos","strategy":"plan-and-execute","reflect":true,"includeTrace":true}'
```

`includeTrace: true` inclui os eventos de diagnóstico na resposta. A resposta da LLM é orientada a ser concisa e a informar brevemente falhas em consultas externas.

Os erros de validação, estratégia desconhecida e timeout retornam `400`, `422` e `504`, respectivamente; consulte [contrato HTTP](./contracts/chat-api.md).

## Validar sem serviços externos

```sh
npm test
npm run typecheck
```

Os testes de integração usam uma aplicação Express local com estratégias fakes determinísticas. Não precisam de OpenRouter, credenciais, MySQL ou conexão externa.
