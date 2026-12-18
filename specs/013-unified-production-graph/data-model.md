# Modelo de dados: Unified Production Graph

O grafo e seus eventos são dados transitórios por solicitação. O estado não altera o esquema SQLite nem persiste conteúdo de raciocínio.

## Estado do grafo

Representa a entrada acumulada durante a execução de uma solicitação de chat.

| Campo | Tipo | Regra |
|---|---|---|
| `request` | solicitação validada | Inclui mensagem, contexto de execução, estratégia opcional e opções atuais do chat. |
| `context` | string | Contexto pronto para a estratégia, montado a partir da mensagem, histórico, resumo, memórias e orientações existentes. |
| `contextBreakdown` | contagens existentes | Preserva as métricas de orçamento de contexto retornadas atualmente por `buildContext`. |
| `route` | `react \| plan-and-execute \| reflect:react` | Rota validada, selecionada automaticamente ou fornecida como override. |
| `routeSource` | `automatic \| override` | Identifica como a rota foi escolhida. |
| `reason` | string não vazia | Justificativa operacional concisa; no override, indica a escolha do cliente. |
| `result` | resultado de estratégia | Resposta, eventos internos e métricas da estratégia escolhida. |
| `answer` | string | Resposta final definida pelo nó `response`. |
| `trace` | lista ordenada de eventos | Eventos produzidos pelos nós e pelas estratégias, com sequência monotônica. |
| `metrics` | métricas de execução | Soma as chamadas e tokens reportados pelo roteador e pela estratégia; a duração mede a execução do grafo. Roteamento por override não adiciona chamada do roteador. |

O `ChatService` continua buscando dados persistidos e iniciando o timeout. O nó `context` transforma esses dados em contexto para a execução do grafo; o grafo não assume responsabilidade pela persistência de conversas ou memórias.

## Rota e decisão

| Campo | Tipo | Obrigatório | Regra |
|---|---|---:|---|
| `route` | enumeração | Sim | Uma das três rotas aceitas pelo grafo. |
| `reason` | string | Sim | Após trim, deve conter conteúdo. |
| `source` | `automatic \| override` | Sim no evento | Indica seleção estruturada ou escolha explícita do pedido. |

Para seleção automática, a saída da LLM é validada pelo schema Zod antes de ser guardada no estado. Para override, a estratégia é validada contra o mesmo conjunto permitido e o roteador registra a origem sem consultar o modelo.

Tabela inicial para o prompt do roteador:

| Rota | Critério de seleção |
|---|---|
| `react` | Consulta operacional direta ou tarefa que exige usar ferramentas interativamente para obter fatos atuais. |
| `plan-and-execute` | Pedido que exige várias etapas dependentes, com plano explícito de execução e síntese final. |
| `reflect:react` | Diagnóstico ou recomendação em que uma resposta ReAct baseada em ferramentas deve ser revisada contra o pedido e as observações antes de responder. |

Os critérios são diretrizes para o modelo, não garantias de correção; a estratégia e a resposta continuam sob os contratos existentes.

## Evento de trace

Cada `TraceEventDraft` contém o campo obrigatório `node`; `TraceEvent` acrescenta `sequence`.

| Campo | Tipo | Regra |
|---|---|---|
| `type` | união discriminada existente + `context`, `route` | Distingue eventos atuais e novos eventos da orquestração. |
| `node` | nome de nó | Obrigatório em todo evento, incluindo eventos internos produzidos por estratégias. |
| `sequence` | inteiro positivo | Atribuído em ordem de emissão ao trace final. |
| dados do evento | campos discriminados | Mantêm os dados atuais de `thought`, `action`, `observation`, `plan`, `critique`, `summarize` e `answer`; `route` contém `route`, `reason` e `source`. |

Nomes de nó do grafo de produção: `context`, `router`, `react`, `plan-and-execute`, `reflect:react` e `response`. Eventos provenientes da execução interna da estratégia são atribuídos ao respectivo nó de estratégia; o nó de resposta emite o evento `answer` final. O evento `context` informa métricas de contexto, não o conteúdo integral do prompt. Execuções de estratégia fora do grafo mantêm o nome da estratégia que emitiu o evento.

## Solicitação de chat

O controller mantém os campos atuais. `strategy` permanece opcional; se presente, deve corresponder a uma rota válida. Um valor não suportado resulta em erro explícito e não é substituído por encaminhamento automático. `reflect` e `includeTrace` preservam seus comportamentos existentes.

## Validações e transições

1. A entrada HTTP é validada antes de iniciar o serviço.
2. `context` monta o contexto e registra o evento sem incluir o texto integral do prompt no trace.
3. `router` escolhe uma rota via saída estruturada ou aceita a rota explícita; saída inválida ou justificativa vazia encerra a execução com erro.
4. Exatamente um dos três nós de estratégia executa por solicitação.
5. `response` define `answer` e adiciona o evento final.
6. Os eventos são sequenciados uma vez no final; erros não são convertidos em respostas de sucesso.
