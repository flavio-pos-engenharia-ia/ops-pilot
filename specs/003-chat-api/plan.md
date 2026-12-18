# Implementation Plan: API de Chat

**Branch**: `003-chat-api` | **Date**: 2026-11-29 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/003-chat-api/spec.md`

## Summary

Disponibilizar `POST /chat` para executar uma estratégia registrada, opcionalmente envolvida por reflexão, e retornar resposta, trace e métricas. A solução reutiliza Express, Zod, as estratégias e as ferramentas JSON existentes; separa validação HTTP, orquestração do serviço e registro de agentes; e traduz erros de estratégia desconhecida e timeout para respostas HTTP explícitas.

## Technical Context

**Language/Version**: TypeScript ESM strict, Node.js 24 LTS.

**Primary Dependencies**: Express 5, Zod 4, LangChain/LangGraph já usados pelo projeto; nenhuma dependência nova prevista.

**Storage**: Sem persistência de conversas. As ferramentas das estratégias continuam usando `data/opspilot.json` pelo runtime JSON existente.

**Testing**: `node:test` via `tsx`; teste de integração HTTP local com estratégia fake determinística; `npm test` e `npm run typecheck`.

**Target Platform**: Processo servidor Node.js 24.

**Project Type**: Serviço HTTP Express integrado ao agente existente.

**Performance Goals**: Responder com resultado antes de 180 segundos ou terminar a solicitação com `504` ao atingir o prazo.

**Constraints**: Validar entrada externa com Zod; manter o limite de iterações padrão de 8 usado pela arena, pois o contrato comum de estratégia exige `maxIterations`; integração sem chamadas externas; manter configuração de segredos no carregamento nativo de ambiente já usado pelo projeto.

**Scale/Scope**: Uma rota `POST /chat`; duas estratégias base atuais (`react`, `plan-and-execute`); opção booleana de reflexão; sem autenticação, histórico de chat ou mudanças de persistência.

## Constitution Check

### Gate inicial

- **I. Arquitetura MVC**: PASS — serviço de chat orquestra estratégias, controller traduz solicitação/resposta HTTP, e o servidor compõe dependências.
- **II. Zod nas fronteiras**: PASS — schema Zod para corpo HTTP; as saídas do agente continuam sujeitas às validações existentes.
- **III. Erros de domínio**: PASS — erros de estratégia desconhecida e timeout são classes de domínio e traduzidos na borda HTTP.
- **IV. Testes e qualidade**: PASS — testes `node:test` cobrem comportamento novo; comandos de typecheck e testes serão executados durante a implementação.
- **V. Segurança e secrets**: PASS — configuração de runtime usa variáveis de ambiente e não requer ler `.env`; a integração usa estratégia fake e não envia dados a terceiros.
- **VI. Funções puras**: PASS — validação e resolução mantêm lógica isolada; efeitos de Express, relógio e ferramentas ficam nas bordas.
- **VII. Specs versionadas**: PASS — spec e artefatos de design ficam em `specs/003-chat-api/`.

Não há bloqueios constitucionais antes da pesquisa e do desenho.

## Project Structure

### Documentation (this feature)

```text
specs/003-chat-api/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
└── contracts/
    └── chat-api.md
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── index.ts                     # Criação do registro comum de estratégias base
│   └── index.test.ts                # Contrato e inicialização lazy do registro
├── controllers/
│   └── chat-controller.ts           # Validação HTTP e mapeamento de respostas
├── http/
│   ├── server.ts                    # Composição Express e inicialização do servidor
│   └── server.test.ts               # Integração HTTP local com estratégia fake
├── services/
│   ├── chat-service.ts              # Seleção, reflexão e limite de execução
│   └── domain-errors.ts             # Erros de domínio específicos do chat
├── arena.ts                         # Reutiliza o registro comum sem mudar a CLI
├── arena.test.ts                    # Compatibilidade das estratégias da arena
├── index.ts                         # Inicializa o servidor HTTP do comando dev
└── services/
    └── chat-service.test.ts         # Seleção, reflexão e timeout
```

**Structure Decision**: Manter o serviço Node existente e adicionar a fronteira Express em `src/http/`. O controller permanece em `src/controllers/`, a orquestração em `src/services/` e o registro de agentes em `src/agents/index.ts`, conforme MVC e o pedido da feature. `src/arena.ts` consome o mesmo registro para evitar divergência de estratégias; a arena continua oferecendo os nomes refletidos que já expõe.

## Design Decisions

- O registro expõe estratégias base (`react` e `plan-and-execute`); `reflect` seleciona a aplicação de `withReflection` à estratégia resolvida, sem duplicar nomes refletidos na entrada HTTP.
- O limite de iterações não é exposto no body; o serviço fornece `8`, alinhado ao padrão da arena e ao contrato `StrategyInput`.
- O limite de 180 segundos cobre toda a execução selecionada, inclusive reflexão. O serviço rejeita com erro de domínio de timeout e a borda traduz para `504`; como `ReasoningStrategy.run` não recebe sinal de cancelamento, o prazo limita a resposta HTTP, mas não garante interromper trabalho já iniciado.
- A criação da aplicação aceita dependências injetadas, incluindo registro e fábrica de reflexão, para permitir integração local determinística sem OpenRouter.
- O processo real compõe o runtime JSON e as estratégias existentes; `npm run dev` continua iniciando por `src/index.ts`, que delega ao servidor HTTP.
- O schema HTTP responde com `400` e `issues` para entradas inválidas, `422` para estratégia não registrada, `504` para timeout e `500` genérico para falhas inesperadas, sem retornar sucesso parcial; falhas inesperadas são registradas sem expor segredos ao cliente.

## Constitution Check (post-design)

- **I. Arquitetura MVC**: PASS — registro/agentes, serviço, controller e composição HTTP são responsabilidades separadas.
- **II. Zod nas fronteiras**: PASS — o body HTTP e as variáveis de ambiente usadas pelo servidor são validados; estratégias preservam suas validações atuais.
- **III. Erros de domínio**: PASS — erros previsíveis são classes de domínio traduzidas para status e JSON na camada HTTP; falhas imprevistas não são mascaradas como sucesso.
- **IV. Testes e qualidade**: PASS — integração usa fakes e loopback local; não requer LLM, MySQL nem rede externa.
- **V. Segurança e secrets**: PASS — nenhuma credencial é embutida ou lida de `.env` durante desenvolvimento; erros HTTP inesperados não expõem detalhes internos.
- **VI. Funções puras**: PASS — seleção e normalização são determinísticas; timer, servidor e ferramentas são efeitos de borda.
- **VII. Specs versionadas**: PASS — spec, plano, modelo, contrato e quickstart estão no diretório versionável da feature.

Nenhuma violação constitucional requer justificativa.

## Complexity Tracking

Não há violações constitucionais nem componentes de projeto adicionais a justificar.
