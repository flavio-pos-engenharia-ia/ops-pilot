# Research: Memória Semântica por Usuário

## Decisões

### Embeddings locais

- **Decision**: Usar `@huggingface/transformers` com a pipeline `feature-extraction` e o modelo ONNX `onnx-community/all-MiniLM-L6-v2-ONNX`, configurado com pooling `mean` e normalização. Inicializar a pipeline sob demanda e compartilhar uma promise singleton; limpar a promise se a primeira inicialização falhar.
- **Rationale**: O usuário especificou o pacote, a família do modelo, o pooling e a normalização. Os tipos e exemplos da versão instalada do Transformers.js apresentam `onnx-community/all-MiniLM-L6-v2-ONNX` para essa pipeline e o uso de `pooling: 'mean'` com `normalize: true`. O modelo produz vetores densos de 384 dimensões. O cache de aplicação evita baixar os mesmos pesos em cada reinicialização.
- **Alternatives considered**: Chamar um serviço externo de embeddings foi rejeitado por contrariar o requisito de processamento local. Trocar por um modelo multilíngue foi rejeitado nesta etapa porque o usuário nomeou explicitamente este modelo.
- **Limitation**: O cartão do modelo descreve uso em inglês e truncamento após 256 subwords. A qualidade das lembranças em português não é garantida pela documentação; mantemos o modelo pedido e registramos essa limitação como risco verificável, em vez de afirmar suporte multilíngue.

### Similaridade e armazenamento dos vetores

- **Decision**: Persistir o vetor normalizado de 384 dimensões como bytes Float32 em BLOB e calcular produto escalar na aplicação, carregando somente lembranças do usuário solicitado. Comparar todos os vetores desse usuário para deduplicação; em recall, filtrar por `>= 0.3`, ordenar e limitar a três.
- **Rationale**: Vetores normalizados permitem usar o produto escalar como medida de similaridade. Para o escopo atual, a varredura por usuário dispensa extensão vetorial e dependência de armazenamento adicional. Empates são ordenados deterministicamente por `created_at` e `id`.
- **Alternatives considered**: Um serviço de busca vetorial ou extensão SQLite especializada não é necessário para o conjunto de operações e o limite de resultados especificados. Persistir vetores como JSON foi rejeitado porque o pedido exige BLOB e Float32 é compacto.

### SQLite BLOB

- **Decision**: Usar `node:sqlite` existente e bindar uma view tipada para gravar o embedding; ler o BLOB como `Uint8Array` e reconstruir os valores Float32 com ordem de bytes explicitada.
- **Rationale**: A documentação do Node.js 24 permite `TypedArray`, `DataView`, `ArrayBuffer` e `SharedArrayBuffer` como parâmetros BLOB e retorna BLOBs como `Uint8Array`. Isso suporta a representação compacta sem novo pacote de banco.
- **Alternatives considered**: Guardar os vetores como texto foi rejeitado por tamanho e conversão desnecessários; adicionar uma biblioteca de vetores foi rejeitado por custo e complexidade incompatíveis com o escopo atual.

### Integração HTTP e limites da feature

- **Decision**: Tornar `userId` obrigatório no corpo de `POST /chat`, recuperar memória antes da estratégia e não criar endpoints HTTP para `remember` ou `forget`.
- **Rationale**: O pedido inclui explicitamente `userId` no chat e operações `remember`, `recall` e `forget` no contrato de memória, sem definir rotas públicas para as duas últimas operações. Uma interface interna preserva o escopo sem inventar endpoints.
- **Alternatives considered**: Acrescentar `/memory` ou extrair fatos automaticamente das mensagens mudaria o contrato e adicionaria comportamento não solicitado.

## Fontes

- Transformers.js, pipeline API: https://huggingface.co/docs/transformers.js/pipelines
- Transformers.js, API da pipeline: https://huggingface.co/docs/transformers.js/api/pipelines
- Exemplo de feature extraction na versão instalada: `node_modules/@huggingface/transformers/types/pipelines/feature-extraction.d.ts`
- Transformers.js, configuração de cache e modelos locais: https://huggingface.co/docs/transformers.js/main/api/env
- Cartão do modelo all-MiniLM-L6-v2: https://huggingface.co/sentence-transformers/all-MiniLM-L6-v2
- Node.js 24, conversão SQLite/BLOB: https://nodejs.org/docs/latest-v24.x/api/sqlite.html
- Padrões locais de SQLite e testes: `src/store/sqlite-conversation-store.ts`, `src/store/sqlite-ops-store.ts` e `src/store/sqlite-conversation-store.test.ts`.
