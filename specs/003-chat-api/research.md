# Pesquisa: API de Chat

## Contexto levantado

- O projeto já depende de Express 5, Zod 4, LangChain, LangGraph e `tsx`; a configuração TypeScript é ESM estrita.
- `ReasoningStrategy.run` recebe `question` e `maxIterations`, retornando `answer`, `trace` e `metrics`.
- A arena cria as estratégias `react` e `plan-and-execute`, além das variantes refletidas; seu padrão de iterações é 8.
- `withReflection` aceita um `modelFactory`, permitindo controlar dependências de modelo em testes.
- As ferramentas em runtime usam `JsonIncidentStore` e o arquivo `data/opspilot.json`.
- O projeto separa controllers e services e possui classes de erro de domínio.

## Decisões

### Registro de estratégias

- **Decision**: Centralizar a criação das estratégias base em `src/agents/index.ts` e adaptar a arena para consumir o mesmo registro.
- **Rationale**: O endpoint e a CLI devem usar as mesmas implementações e nomes de estratégia; um registro único evita listas divergentes.
- **Alternatives considered**: Criar outro registro no servidor HTTP; rejeitado por duplicar a composição e permitir inconsistências. Incluir aliases `reflect:*` na entrada HTTP; rejeitado porque o contrato do endpoint usa um booleano `reflect`.

### Separação MVC e erros

- **Decision**: O controller valida o body e traduz erros para HTTP; `ChatService` resolve e executa estratégias; erros previsíveis de estratégia ausente e timeout são classes de domínio.
- **Rationale**: Mantém validação na borda, orquestração no serviço e status HTTP fora da lógica de estratégia, conforme constituição.
- **Alternatives considered**: Colocar toda a seleção e execução no handler Express; rejeitado por ignorar a separação de camadas definida pelo projeto.

### Padrão das estratégias

- **Decision**: Usar `react` quando `strategy` estiver ausente e aplicar reflexão somente quando `reflect` for verdadeiro; usar `maxIterations: 8` internamente.
- **Rationale**: O padrão ReAct vem da spec; o padrão 8 vem da arena e satisfaz o contrato atual das estratégias sem adicionar campos não solicitados ao body.
- **Alternatives considered**: Tornar a estratégia ou o limite obrigatórios no body; rejeitado por divergir do contrato de solicitação definido.

### Limite de execução

- **Decision**: Envolver a execução total em um prazo configurado de 180 segundos, limpar o timer ao resolver e converter o vencimento em erro de domínio que produz `504`.
- **Rationale**: Aplica o limite a estratégia e reflexão como uma única solicitação e torna o timeout testável com um prazo reduzido injetado nos testes.
- **Alternatives considered**: Limitar cada etapa separadamente; rejeitado porque poderia permitir que a solicitação excedesse 180 segundos. Propagar cancelamento às estratégias; não adotado nesta feature porque o contrato `ReasoningStrategy.run` não aceita um sinal e isso exigiria mudança transversal. Assim, o HTTP termina no prazo, mas execução subjacente pode continuar.

### Testes de integração

- **Decision**: Construir a aplicação Express com dependências injetáveis e exercitar o listener em loopback em `src/http/server.test.ts` com estratégia e decorator fake, sem chamadas externas.
- **Rationale**: Verifica roteamento, status, validação e formato real da resposta, enquanto mantém o teste determinístico e independente de OpenRouter e MySQL.
- **Alternatives considered**: Usar um serviço de modelo real; rejeitado por exigir rede e credenciais. Adicionar Supertest; dispensável porque o Node oferece utilitários HTTP e o projeto não precisa de nova dependência.

### Inicialização e configuração

- **Decision**: Manter `npm run dev` como ponto de entrada e iniciar nele o servidor; validar `PORT` com Zod e usar um padrão local de `3000`.
- **Rationale**: O comando já executa `src/index.ts`; definir um padrão e validar uma porta configurável permite inicialização simples e previsível.
- **Alternatives considered**: Trocar o script para apontar diretamente ao servidor HTTP; não necessário, pois o entrypoint atual pode delegar sem mudar a interface de desenvolvimento.

## Questões pendentes

Nenhuma. Os defaults de porta e iterações foram definidos com base nos padrões existentes e na necessidade de inicialização.
