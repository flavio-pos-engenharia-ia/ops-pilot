# OpsPilot

OpsPilot é um copiloto de plantão que gerencia alertas e incidentes de produção. Seu núcleo é um agente LangChain/LangGraph integrado ao OpenRouter.

## Stack

| Camada | Tecnologia |
| --- | --- |
| Runtime | Node.js 24 LTS |
| Linguagem | TypeScript ESM (`"type": "module"`, `strict: true`) |
| Agente IA | LangChain + LangGraph → OpenRouter |
| Validação | Zod em toda fronteira: HTTP, CLI e saída do agente |
| API | Express |
| Banco | MySQL via Sequelize (definitivo); JSON temporário na etapa de raciocínio |
| Testes | `node:test` nativo executado com `tsx` |

## Comandos

```sh
npm run dev        # node --env-file-if-exists=.env --import tsx src/index.ts
npm run arena      # node --env-file-if-exists=.env --import tsx src/arena.ts
npm run bench      # tsx src/bench.ts
npm run seed       # node --import tsx src/db/seed-json.ts
npm run seed:mysql # node --env-file-if-exists=.env --import tsx src/db/seed.ts
npm test           # node --import tsx --test "src/**/*.test.ts"
npm run typecheck  # tsc --noEmit
```

Se `package.json` não existir, trate esses comandos como convenções previstas para o projeto.

## Convenções

- **Arquitetura MVC:** Model → Service → Controller; nenhuma camada deve ser ignorada.
- **Validação:** valide com Zod toda entrada externa: HTTP body, params, CLI, variáveis de ambiente e saída da LLM.
- **Erros de domínio:** use classes próprias, lançadas nos serviços e traduzidas na borda: controller/middleware HTTP e tratamento equivalente na CLI.
- **Testes primeiro:** escreva ao menos um teste `node:test` para cada lógica nova antes de implementá-la.
- **CI local:** `npm run typecheck` e `npm test` devem passar antes de qualquer commit.
- **Secrets:** nunca versione `.env` ou outros secrets; durante o desenvolvimento, nunca leia o conteúdo de `.env`. Use `.env.example` como referência. A aplicação deve carregar variáveis com `--env-file` nativo do Node.js, sem `dotenv`.
- **Funções puras:** prefira funções puras e imutabilidade; mantenha efeitos colaterais isolados nas bordas.
- **Persistência da etapa atual:** a arena usa `data/opspilot.json`; testes usam `MemoryIncidentStore` inicializado desse arquivo. MySQL via Sequelize continua sendo o armazenamento definitivo, mas não é necessário para executar a arena nesta etapa.

## Fluxo de desenvolvimento

Siga o fluxo do Spec Kit do GitHub Copilot: `/speckit.specify` → `/speckit.plan` → `/speckit.tasks` → `/speckit.implement`.

Specs são artefatos de primeira classe: crie-as, revise-as e versione-as junto com o código.

## Segurança no terminal

Não execute `rm -rf`, `sudo` ou `git push --force`. Não leia `.env` pelo terminal. `git push` exige aprovação manual.
