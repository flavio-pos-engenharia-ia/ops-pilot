# Implementation Plan: Memória Semântica por Usuário

**Branch**: `008-semantic-memory` | **Date**: 2026-12-11 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/008-semantic-memory/spec.md`

## Summary

Adicionar lembranças persistentes e isoladas por usuário, com embeddings normalizados gerados localmente pelo modelo solicitado. A implementação usa a tabela SQLite `memories` com vetores em BLOB, calcula similaridade por produto escalar, deduplica acima de `0.92` e recupera no máximo três resultados com similaridade mínima `0.3`. O serviço de chat passa a exigir `userId` e inclui no prompt somente as lembranças recuperadas para esse usuário.

## Technical Context

**Language/Version**: TypeScript ESM, Node.js 24 LTS, `strict: true`

**Primary Dependencies**: `@huggingface/transformers` (nova dependência), `node:sqlite`, Express, Zod, LangChain/LangGraph e OpenRouter já usados pelo projeto

**Storage**: SQLite por `node:sqlite` (`DatabaseSync`); embeddings de 384 valores Float32 serializados em BLOB na tabela `memories`

**Testing**: `node:test` executado com `tsx`; testes de integração com SQLite `:memory:`, estratégias e embeddings determinísticos injetados

**Target Platform**: Servidor Linux com Node.js 24

**Project Type**: Serviço HTTP Express com serviços e stores em camadas

**Performance Goals**: Recuperar no máximo três fatos com similaridade `>= 0.3` e deduplicar somente acima de `0.92`. Não há SLA de latência ou volume especificado; a busca inicial percorre apenas as lembranças do usuário.

**Constraints**: Inferência de embeddings local, sem serviço externo de embeddings; pipeline e modelo inicializados sob demanda e compartilhados como singleton; os arquivos do modelo são baixados e armazenados em cache na primeira inicialização se ainda não estiverem disponíveis. O chat continua usando o provedor OpenRouter existente. O modelo solicitado é descrito como inglês e trunca entradas acima de 256 subwords; a qualidade em português será tratada como risco a validar, sem substituí-lo silenciosamente.

**Scale/Scope**: Um namespace de lembranças por `userId`; recuperação por varredura das lembranças desse usuário, ordenação por produto escalar e limite de três resultados. `remember` e `forget` são operações internas do módulo, sem novos endpoints HTTP nesta entrega.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

- **I. Arquitetura em camadas e contratos — PASS**: o `ChatService` consome o contrato `MemoryStore`; a implementação SQLite fica em um adapter próprio; o controller valida a entrada HTTP.
- **II. Validação nas fronteiras — PASS**: Zod valida `userId` e corpo de `/chat`; a saída do embedding é verificada quanto a dimensão, finitude e normalização antes de persistir ou comparar.
- **III. Testes e qualidade — PASS**: testes `node:test` cobrem store, serviço e HTTP com SQLite isolado e dependências determinísticas; os gates permanecem `npm test` e `npm run typecheck`.
- **IV. Segurança e secrets — PASS**: o texto é processado localmente para criar embeddings; dados do embedding e cache ficam em `data/`, ignorado pelo Git; nenhuma leitura de `.env` é necessária. O texto recuperado continua sujeito ao fluxo de chat/OpenRouter já existente.
- **V. Simplicidade e efeitos controlados — PASS**: sem banco vetorial ou serviço adicional; a busca por produto escalar é suficiente para o escopo atual e fica isolada no adapter.

**Gate result**: PASS. Nenhuma violação constitucional requer exceção.

## Project Structure

### Documentation (this feature)

```text
specs/008-semantic-memory/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   └── chat-api.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── controllers/
│   └── chat-controller.ts       # valida userId obrigatório em POST /chat
├── http/
│   └── server.ts                # compõe o store e traduz erros de memória
├── memory/
│   ├── embeddings.ts            # embedding local e inicialização lazy singleton
│   └── memory-store.ts          # contrato e tipos do módulo de memória
├── services/
│   ├── chat-service.ts          # recall e composição do contexto do prompt
│   └── domain-errors.ts         # erro explícito para falha de memória
└── store/
    ├── sqlite-memory-store.ts   # adapter SQLite, deduplicação e busca vetorial
    └── sqlite-memory-store.test.ts
```

Os testes existentes de `chat-service` e `http/server` serão ampliados; os testes de embedding serão determinísticos por padrão. Um smoke test opt-in validará o modelo real sem tornar a suíte normal dependente de download ou rede.

**Structure Decision**: manter a organização existente de serviço HTTP, serviços e adapters SQLite. O contrato de memória fica no módulo solicitado `src/memory/memory-store.ts`; seu adapter concreto segue o padrão de persistência em `src/store/`. A rota pública afetada é somente `POST /chat`.

## Design Decisions

1. Criar uma pipeline `feature-extraction` com `onnx-community/all-MiniLM-L6-v2-ONNX`, usando `pooling: "mean"` e `normalize: true`, conforme a API documentada da versão instalada do Transformers.js. Inicializar uma única promise sob demanda; manter o modelo carregado depois do primeiro sucesso e limpar a promise se a inicialização falhar, permitindo uma nova tentativa futura.
2. Guardar os pesos no cache de aplicação `data/transformers-cache/`; o primeiro carregamento pode precisar baixar os arquivos do Hugging Face, mas os textos são inferidos localmente e não são enviados a um serviço de embeddings.
3. Persistir cada embedding como 384 floats IEEE-754 de 32 bits em ordem little-endian. O adapter converte o BLOB `Uint8Array` de volta para valores numéricos e valida tamanho e valores antes da comparação.
4. Consultar apenas as linhas do `user_id` solicitado e calcular os produtos escalares em memória. `remember` compara as lembranças desse usuário dentro de uma transação antes de inserir, evitando duplicatas também quando chamadas concorrentes tentam gravar o mesmo fato. `forget` filtra simultaneamente por ID e `user_id`.
5. Ordenar recall por similaridade decrescente; em empate, usar criação mais antiga e depois ID crescente. Filtrar por `>= 0.3` antes de limitar a três. Deduplicação usa estritamente `> 0.92`.
6. Adicionar `userId` obrigatório ao JSON de `/chat`. O `ChatService` chama recall antes da estratégia; inclui somente os fatos retornados junto ao histórico já existente. Uma lista vazia não adiciona seção de memória; uma falha de memória retorna erro explícito e não invoca a estratégia.
7. Não adicionar endpoints de escrita ou exclusão: `remember`, `recall` e `forget` são operações do contrato interno. O chat não extrai nem grava fatos automaticamente.

## Constitution Check (post-design)

- As dependências continuam invertidas pelo contrato de `MemoryStore`; o serviço de chat não acessa SQLite diretamente.
- Validação HTTP e validação do vetor protegem as fronteiras; falhas são propagadas, não convertidas em contexto vazio.
- Persistência e deduplicação terão testes isolados; o modelo real fica fora da suíte padrão.
- Armazenamento de dados e cache permanecem em `data/`, já ignorado pelo Git; nenhuma configuração secreta é introduzida.
- **Gate result**: PASS. Nenhuma exceção ou registro em Complexity Tracking é necessário.
