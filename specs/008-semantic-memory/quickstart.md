# Quickstart: Memória Semântica por Usuário

## Pré-requisitos

- Node.js 24 e dependências instaladas com o lockfile do projeto.
- Nenhuma credencial OpenRouter é necessária para os testes automatizados; eles usam estratégias e embeddings determinísticos.
- O primeiro smoke test do modelo real pode precisar de acesso ao Hugging Face para baixar os pesos. Arquivos do modelo são armazenados no cache local em `data/transformers-cache/`, ignorado pelo Git.

## Validar comportamento determinístico

Após implementar a feature, execute:

```sh
node --import tsx --test \
  src/memory/embeddings.test.ts \
  src/store/sqlite-memory-store.test.ts \
  src/services/chat-service.test.ts \
  src/services/chat-service.persistence.test.ts \
  src/http/server.test.ts
npm run typecheck
```

Resultados esperados:

- O store usa SQLite `:memory:` e testa persistência BLOB, isolamento por usuário, limites `0.3`/`0.92`, ordenação top-3, deduplicação e esquecimento.
- Um teste de recall injeta embeddings determinísticos para um fato e uma consulta semanticamente relacionada sem palavras em comum.
- Os testes de serviço e HTTP verificam `userId` obrigatório, contexto correto, ausência de contexto sem correspondências e falha de memória sem executar a estratégia.
- Nenhum teste padrão baixa o modelo nem chama o OpenRouter.

Execute também a suíte completa:

```sh
npm test
```

`npm test` e `npm run typecheck` devem terminar sem erros.

## Smoke test opcional do modelo real

Execute o teste de integração explicitamente:

```sh
OPSPILOT_MODEL_SMOKE=1 node --import tsx --test \
  src/memory/embeddings.integration.test.ts
```

O teste compara frases semanticamente relacionadas sem termos compartilhados e confirma vetores normalizados de 384 dimensões. A primeira execução pode baixar os pesos; a seguinte deve usar o cache local.

O modelo selecionado é documentado principalmente para inglês. Não interpretar a aprovação do smoke test em inglês como garantia de qualidade equivalente em português; validar frases portuguesas antes de assumir essa cobertura.

## Caminho de aceitação HTTP

1. Enviar `POST /memories` com `userId` e `fact`; confirmar `201` e `{"remembered":true}`. Repetir um fato duplicado e confirmar `200` e `{"remembered":false}`.
2. Enviar `POST /chat` com `message` e `userId`; confirmar `200` e o formato de resposta existente.
3. Confirmar por uma estratégia fake que os fatos incluídos no contexto pertencem somente ao `userId` da solicitação e respeitam o limite de três.
4. Enviar campos ausentes ou em branco para `POST /memories`, ou `userId` ausente/em branco para `/chat`; confirmar `400`.
5. Configurar o store fake para falhar ao gravar/consultar memória; confirmar `503 MEMORY_UNAVAILABLE`; no chat, nenhuma estratégia deve ser executada.

Consulte [o contrato HTTP](./contracts/chat-api.md) e o [modelo de dados](./data-model.md) para os formatos e regras completos.
