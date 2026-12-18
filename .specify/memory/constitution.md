<!--
Sync Impact Report
Version change: 1.0.0 -> 2.0.0
Modified principles:
- I. Arquitetura MVC -> I. Arquitetura em camadas e contratos
- II. Zod nas fronteiras -> II. Validação nas fronteiras
- III. Erros de domínio -> incorporated into I. Arquitetura em camadas e contratos
- IV. Testes e qualidade -> III. Testes e qualidade
- V. Segurança e secrets -> IV. Segurança e secrets
- VI. Funções puras -> V. Simplicidade e efeitos controlados
- VII. Desenvolvimento orientado por specs -> incorporated into Fluxo de Desenvolvimento
Added sections: Restrições Técnicas; Fluxo de Desenvolvimento
Removed sections: none
Follow-up TODOs: none
-->
# Constituição do OpsPilot

## Princípios centrais

### I. Arquitetura em camadas e contratos
Siga Model → Service → Controller sem ignorar camadas. Defina erros de domínio como classes,
lançando-os nos serviços e traduzindo-os nas bordas HTTP e CLI. Stores devem implementar
contratos de persistência explícitos, sem acoplar serviços à tecnologia de armazenamento.

### II. Validação nas fronteiras
Valide com Zod toda entrada externa (corpo e parâmetros HTTP, CLI e variáveis de ambiente) e
toda saída da LLM. Não permita que dados não validados avancem para as camadas de domínio.

### III. Testes e qualidade
Toda lógica nova começa com ao menos um teste `node:test`. Testes de persistência devem cobrir
comportamentos relevantes usando armazenamento isolado e reproduzível. `npm run typecheck` e
`npm test` devem passar antes de qualquer commit.

### IV. Segurança e secrets
Nunca versione `.env` ou outros secrets, nem leia o conteúdo de `.env` durante o desenvolvimento.
Use `.env.example` como referência. Carregue variáveis com `--env-file` nativo do Node.js, sem
`dotenv`. Não execute `rm -rf`, `sudo` ou `git push --force`; `git push` exige aprovação manual.

### V. Simplicidade e efeitos controlados
Prefira funções puras e imutabilidade; mantenha efeitos colaterais isolados nas bordas. Escolha
a solução mais simples que satisfaça os requisitos, sem adicionar abstrações ou dependências
desnecessárias.

## Restrições Técnicas

- Ambiente de execução: Node.js 24 LTS.
- Linguagem: TypeScript ESM (`"type": "module"`, `strict: true`).
- Agente de IA: LangChain + LangGraph integrado ao OpenRouter (`@langchain/core`,
  `@langchain/langgraph`, `@langchain/openai`).
- Validação: Zod nas fronteiras HTTP, CLI, variáveis de ambiente e saída do agente.
- API: Express.
- Persistência: SQLite usando `node:sqlite` (`DatabaseSync`); não usar MySQL, Sequelize ou
  outro banco tradicional como armazenamento definitivo.
- Testes: `node:test` nativo executado com `tsx`.

## Fluxo de Desenvolvimento

Siga `/speckit.specify` → `/speckit.plan` → `/speckit.tasks` → `/speckit.implement`. Specs são
artefatos Markdown de primeira classe em `specs/`: crie-as antes da implementação, revise-as e
versione-as junto com o código. Antes de cada commit, execute `npm test` e `npm run typecheck`;
ambos devem passar.

## Governança

Esta constituição se aplica a toda spec, plano, tarefa e alteração de código e prevalece sobre
práticas conflitantes. Uma alteração deve atualizar este documento e seu relatório de impacto
quando mudar requisitos obrigatórios. Mudanças incompatíveis nos princípios ou restrições
exigem aumento MAJOR; novos princípios ou expansão material exigem MINOR; esclarecimentos sem
mudança semântica exigem PATCH. Toda revisão deve verificar a conformidade com estes princípios,
os testes e os gates de qualidade antes de integrar alterações.

**Versão**: 2.0.0 | **Ratificada**: 2026-11-28 | **Última alteração**: 2026-12-06
