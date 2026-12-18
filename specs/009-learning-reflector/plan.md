# Implementation Plan: Refletor de Aprendizado Durável

**Branch**: `009-learning-reflector` (setup fallback; checkout: `master`) | **Date**: 2026-12-11 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/009-learning-reflector/spec.md`

## Summary

Depois que uma resposta bem-sucedida do chat for preparada e persistida no histórico, avaliar de forma assíncrona somente a mensagem mais recente do usuário. Uma saída estruturada e validada decide se existe um único fato durável e seguro para registrar por meio do `MemoryStore` existente. O chat também disponibiliza uma ferramenta `forget_preference` vinculada ao `userId` da requisição, permitindo remover uma lembrança própria sem aceitar identidade fornecida pelo modelo.

## Technical Context

**Language/Version**: TypeScript ESM, Node.js 24 LTS, `strict: true`

**Primary Dependencies**: `@langchain/core`, `@langchain/openai`, `@langchain/langgraph`, Zod; sem novas dependências previstas.

**Storage**: SQLite via `node:sqlite` e `SqliteMemoryStore`; reutilizar a tabela `memories` e o contrato `MemoryStore`.

**Testing**: `node:test` executado com `tsx`; testes determinísticos com modelos, stores e estratégias fake.

**Target Platform**: Serviço HTTP Node.js em Linux.

**Project Type**: Serviço web com camadas de agentes, serviços, stores e controladores.

**Performance Goals**: A resposta do chat não espera pela avaliação estruturada nem pelo `remember`; o trabalho de aprendizado é iniciado sem ser aguardado depois que a resposta é produzida. Se o aprendizado falhar, o resultado já produzido permanece inalterado.

**Constraints**:
- Avaliar exclusivamente `request.message`; não enviar histórico ou resposta do assistente à etapa de aprendizado.
- Validar toda saída estruturada com Zod; saída inválida ou incerta não pode gravar fatos.
- Não registrar segredos, credenciais, dados pessoais sensíveis nem detalhes transitórios; aplicar uma triagem conservadora antes de persistir e não registrar o conteúdo das mensagens em logs.
- Criar ferramentas de memória por requisição, vinculadas ao `userId` validado; identidade não é argumento fornecido pelo modelo.
- Não criar tabela, endpoint HTTP ou dependência adicional.

**Scale/Scope**: Até uma avaliação estruturada adicional por resposta bem-sucedida elegível, com custo de inferência correspondente; zero ou uma gravação por mensagem. `remember` continua responsável pela representação semântica, deduplicação e persistência existentes. A ferramenta de esquecimento só fica disponível durante uma execução de chat identificada.

## Constitution Check

### Pré-design

| Princípio | Status | Aplicação |
|---|---|---|
| Arquitetura em camadas e contratos | PASS | Um serviço de memória encapsula a reflexão; `ChatService` orquestra; ferramentas de agente chamam o contrato `MemoryStore`; a identidade vem do limite HTTP já validado. |
| Validação nas fronteiras | PASS | Zod valida a saída estruturada e o argumento da ferramenta; a entrada HTTP continua validada pelo controller existente. |
| Testes e qualidade | PASS | Adicionar testes `node:test` para decisão de aprendizado, operação assíncrona, isolamento, ferramenta e integração no chat. |
| Segurança e secrets | PASS | Não persistir conteúdo sensível, não aceitar `userId` do modelo e não registrar mensagens/fatos em logs. |
| Simplicidade e efeitos controlados | PASS | Reutilizar modelo, `MemoryStore`, banco e dependências existentes; sem fila, tabela ou serviço externo novos. |

### Pós-design

**PASS**: A solução mantém as camadas existentes, valida a saída do agente, limita a identidade ao contexto da requisição, e não altera o schema persistente. O único efeito adicional no chat é o início de um trabalho assíncrono com falha observável e sem efeito retroativo sobre a resposta.

## Research Summary

As decisões e alternativas avaliadas estão em [research.md](./research.md). Não há decisões pendentes de esclarecimento.

## Phase 1 Design Artifacts

- [Modelo de dados](./data-model.md): representa a saída transitória de aprendizado e documenta o reuso de `Memory`.
- [Contrato do refletor](./contracts/learning-reflector.md): define entrada, saída estruturada, validação e comportamento de falha.
- [Contrato da ferramenta de esquecimento](./contracts/forget-preference.md): define o argumento, o vínculo de identidade e os resultados observáveis.
- [Guia de validação](./quickstart.md): descreve cenários determinísticos e comandos de teste.

## Project Structure

### Documentation (this feature)

```text
specs/009-learning-reflector/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── learning-reflector.md
│   └── forget-preference.md
└── tasks.md
```

### Source Code (repository root)

```text
src/
├── agents/
│   ├── memory-tools.ts              # Ferramenta de esquecimento por requisição
│   ├── memory-tools.test.ts
│   ├── types.ts                      # Contexto opcional de ferramentas por execução
│   ├── react.ts                      # Mescla ferramentas estáticas e da requisição
│   ├── plan-and-execute.ts           # Disponibiliza ferramenta no executor
│   └── reflection.ts                 # Propaga contexto em estratégias decoradas
├── memory/
│   ├── learning-reflector.ts         # Saída estruturada e gravação assíncrona
│   ├── learning-reflector.test.ts
│   └── memory-store.ts               # Contrato persistente existente
├── services/
│   ├── chat-service.ts               # Agenda aprendizado após resposta e compõe contexto
│   └── chat-service.test.ts
├── http/
│   └── server.ts                     # Injeta refletor e fábrica de ferramenta
└── store/
    └── sqlite-memory-store.ts        # Reuso; sem alteração de schema prevista
```

**Structure Decision**: Manter o serviço de aprendizado em `src/memory/`, as ferramentas em `src/agents/` e a orquestração do ciclo após a resposta em `ChatService`. As ferramentas por usuário são fornecidas como contexto opcional de execução às estratégias React e Plan-and-Execute, preservando as ferramentas estáticas usadas por chamadas sem contexto de chat, como a arena.

