# Feature Specification: Consulta de Status de Provedores Externos

**Feature Branch**: `005-provider-status-check`

**Created**: 2026-12-06

**Status**: Draft

**Input**: User description: "Tool de status de provedores externos: Tool check_provider_status em src/agents/tools.ts: consulta a statuspage pública do provedor via API statuspage.io (sem chave): github -> https://www.githubstatus.com/api/v2/status.json; cloudflare -> https://www.cloudflarestatus.com/api/v2/status.json. Parâmetro provider (enum: github | cloudflare, default "github", .describe explicando). Descrição orientada a quando usar: suspeita de problema externo, "é o nosso ou do provedor?", dependência fora do ar. Resiliência: timeout de 5s via AbortSignal.timeout; falha de rede ou 5xx, UMA nova tentativa; resposta validada com zod ({ status: { indicator, description } }); qualquer falha final retorna string de erro legível como resultado da tool (erro é observação - nunca lançar exceção para fora da tool). Retorno compacto (indicador + descrição, uma linha), para não inflar o contexto. Teste: a função de fetch é injetável; testes cobrem sucesso, timeout e resposta inválida sem uso de rede (fake fetch)."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Diagnosticar indisponibilidade externa (Priority: P1)

Como pessoa de plantão, quero consultar o status público do GitHub ou Cloudflare quando
suspeitar de uma falha externa, para distinguir um problema do OpsPilot de uma dependência
indisponível.

**Why this priority**: Identificar rapidamente se uma dependência externa está degradada ajuda
a direcionar a investigação e evita atribuir ao serviço local uma falha do provedor.

**Independent Test**: Consultar cada provedor com uma resposta pública válida e confirmar que o
resultado mostra o indicador e a descrição do provedor em uma única linha.

**Acceptance Scenarios**:

1. **Given** a pessoa de plantão suspeita de problema no GitHub e não escolhe um provedor,
   **When** consulta o status, **Then** recebe o indicador e a descrição atuais do GitHub em
   uma única linha.
2. **Given** a pessoa suspeita de indisponibilidade do Cloudflare, **When** escolhe Cloudflare
   e consulta o status, **Then** recebe o indicador e a descrição atuais do Cloudflare em uma
   única linha.
3. **Given** o agente avalia se uma dependência externa pode explicar um alerta, **When** decide
   se deve consultar o status, **Then** a descrição da ferramenta deixa claro que ela serve para
   suspeitas de problemas externos e para distinguir falhas locais de falhas do provedor.

### User Story 2 - Continuar a investigação diante de falhas na consulta (Priority: P1)

Como pessoa de plantão, quero receber uma observação legível quando a consulta externa falhar,
para que uma falha da página de status não interrompa a investigação do incidente.

**Why this priority**: A própria dependência de status pode estar inacessível; essa situação não
deve impedir o agente de relatar o que conseguiu observar ou de continuar a investigação.

**Independent Test**: Simular timeout, falha de rede, resposta de servidor indisponível e
resposta inválida, confirmando tentativas limitadas e uma mensagem legível como resultado.

**Acceptance Scenarios**:

1. **Given** a consulta falha por rede ou por indisponibilidade do servidor, **When** a
   ferramenta tenta novamente uma vez e a falha persiste, **Then** retorna uma mensagem
   legível como resultado e não propaga uma exceção para o agente.
2. **Given** o provedor não responde dentro do limite de uma tentativa, **When** a consulta
   termina em timeout, **Then** a falha é tratada como resultado observável e a investigação
   pode continuar.
3. **Given** a resposta do provedor não contém os dados de status esperados, **When** a
   ferramenta valida a resposta, **Then** retorna uma mensagem legível sem apresentar os dados
   inválidos como status.

### Edge Cases

- Um timeout ou uma falha de rede recebe no máximo uma nova tentativa; uma segunda falha
  termina a consulta com uma mensagem legível.
- Uma resposta HTTP 5xx recebe no máximo uma nova tentativa; outras respostas HTTP malsucedidas
  terminam com uma mensagem legível sem repetir a consulta.
- Uma resposta bem-sucedida cujo conteúdo não corresponde ao formato esperado é rejeitada e
  não é apresentada como status válido.
- A descrição do status pode conter espaços; o resultado ainda deve permanecer em uma única
  linha.
- Testes não podem depender de acesso à rede pública.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O OpsPilot MUST disponibilizar a ferramenta `check_provider_status` em
  `src/agents/tools.ts` para consultar o estado público de uma dependência externa.
- **FR-002**: A ferramenta MUST aceitar o provedor `github` ou `cloudflare`; quando omitido,
  deve consultar `github`. A descrição associada ao parâmetro (por `.describe`) MUST explicar
  sua finalidade.
- **FR-003**: A descrição da ferramenta MUST orientar seu uso quando houver suspeita de
  problema externo, dúvida entre falha local e do provedor, ou dependência indisponível.
- **FR-004**: A consulta MUST usar a página pública de status correspondente ao provedor
  selecionado, sem exigir chave de acesso: GitHub
  (`https://www.githubstatus.com/api/v2/status.json`) ou Cloudflare
  (`https://www.cloudflarestatus.com/api/v2/status.json`).
- **FR-005**: A resposta MUST ser validada com Zod e considerada válida somente quando
  corresponder ao formato `{ status: { indicator, description } }`, com `indicator` e
  `description` como strings.
- **FR-006**: Cada tentativa de consulta MUST usar `AbortSignal.timeout` e terminar após no
  máximo cinco segundos. Timeout ou falha de rede e resposta HTTP 5xx MUST permitir no máximo
  uma nova tentativa; nenhuma tentativa adicional deve ocorrer. Outros erros finais, inclusive
  resposta inválida ou resposta HTTP malsucedida que não seja 5xx, MUST terminar sem nova
  tentativa.
- **FR-007**: Se a consulta terminar em falha, a ferramenta MUST retornar uma string de erro
  legível como resultado observável da ferramenta e MUST NOT propagar uma exceção para fora
  dela.
- **FR-008**: Em caso de sucesso, a ferramenta MUST retornar apenas o indicador e a descrição
  do status em uma única linha.
- **FR-009**: O comportamento de consulta MUST permitir que os testes substituam a função de
  busca por uma implementação falsa, sem acesso à rede.
- **FR-010**: Testes MUST cobrir sucesso, timeout e resposta inválida. Também MUST verificar
  que falhas de rede e respostas HTTP 5xx recebem no máximo uma nova tentativa e que falhas
  finais retornam uma mensagem legível sem lançar exceção.

### Key Entities

- **Provedor externo**: dependência monitorada identificada como GitHub ou Cloudflare, com uma
  fonte pública de status correspondente.
- **Observação de status**: indicador e descrição apresentados pela fonte pública para
  comunicar a condição atual do provedor.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em 100% das consultas bem-sucedidas, a pessoa de plantão recebe o indicador e a
  descrição correspondentes ao provedor selecionado em uma única linha.
- **SC-002**: Em 100% dos casos de falha terminal testados, a consulta retorna uma mensagem de
  erro legível e não interrompe a execução do agente por meio de uma exceção propagada.
- **SC-003**: Uma falha de rede ou indisponibilidade do servidor causa no máximo duas tentativas
  de consulta no total; nenhuma falha causa tentativas ilimitadas.
- **SC-004**: Uma tentativa que não recebe resposta termina em até cinco segundos.
- **SC-005**: Todos os casos de sucesso, timeout e resposta inválida podem ser verificados sem
  depender da disponibilidade da rede pública.

## Assumptions

- O status exibido é a observação atual publicada pelo provedor; a ferramenta não diagnostica
  a causa de falhas locais nem substitui as demais verificações do agente.
- Timeout é tratado como falha transitória de rede e, portanto, permite a única nova tentativa
  prevista para falhas de rede.
- Os provedores suportados nesta versão são somente GitHub e Cloudflare; outros provedores
  estão fora do escopo.
- As URLs públicas e a ausência de chave, o prazo de cinco segundos, a única nova tentativa,
  a validação do formato, a substituição da função de busca nos testes e as mensagens de erro
  como resultado são restrições explícitas do pedido.
