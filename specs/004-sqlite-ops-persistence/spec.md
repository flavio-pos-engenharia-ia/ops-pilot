# Feature Specification: Persistência Real de Operações

**Feature Branch**: `004-sqlite-ops-persistence`

**Created**: 2026-12-06

**Status**: Draft

**Input**: User description: "Persistência real de operações: armazenar serviços, alertas, incidentes e runbooks; disponibilizar consulta de incidentes e runbooks nas tools; usar cenário Mercadinho reproduzível e cobrir os fluxos com testes."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Preservar o estado operacional (Priority: P1)

Como pessoa de plantão, quero que serviços, alertas e incidentes permaneçam disponíveis entre
execuções, para que o contexto operacional não desapareça ao reiniciar o OpsPilot.

**Why this priority**: Sem persistência, o histórico e o estado corrente não podem ser usados
com confiabilidade em uma operação real.

**Independent Test**: Carregar o cenário operacional, encerrar e reabrir o runtime e confirmar
que os mesmos serviços, alertas e incidentes continuam disponíveis.

**Acceptance Scenarios**:

1. **Given** o runtime foi iniciado e recebeu operações, **When** ele é encerrado e iniciado
   novamente, **Then** os registros continuam disponíveis com os mesmos estados e relações.
2. **Given** a instalação ainda não tem dados de referência, **When** o cenário Mercadinho é
   carregado duas vezes, **Then** há cinco serviços, seis alertas (três disparando e três
   resolvidos) e os runbooks esperados, sem duplicação.

---

### User Story 2 - Consultar e acompanhar incidentes (Priority: P1)

Como pessoa de plantão, quero abrir, listar e resolver incidentes, para acompanhar o estado
atual e consultar incidentes já resolvidos.

**Why this priority**: O ciclo de vida do incidente é a ação operacional central do copiloto.

**Independent Test**: Abrir um incidente, encontrá-lo na listagem padrão, resolvê-lo e
confirmar que ele aparece nas consultas de resolvidos com seus dados de resolução.

**Acceptance Scenarios**:

1. **Given** há incidentes abertos e resolvidos, **When** a pessoa consulta incidentes sem
   informar filtro, **Then** recebe apenas os incidentes abertos.
2. **Given** há incidentes em ambos os estados, **When** a pessoa escolhe `open`, `resolved`
   ou `all`, **Then** recebe apenas os incidentes que correspondem ao filtro.
3. **Given** um serviço conhecido, **When** a pessoa solicita a abertura de um incidente,
   **Then** o incidente é registrado com estado aberto e dados de resolução nulos.
4. **Given** um incidente aberto, **When** a pessoa o resolve, **Then** seu estado muda para
   resolvido e o registro contém a data de resolução.

---

### User Story 3 - Consultar procedimentos de resposta (Priority: P2)

Como pessoa de plantão, quero consultar o runbook de um serviço pelo nome ou identificador,
para executar procedimentos de resposta consistentes.

**Why this priority**: Procedimentos diretamente acessíveis reduzem a incerteza durante a
resposta a alertas e incidentes.

**Independent Test**: Consultar os runbooks de checkout, payments e auth e confirmar que cada
consulta retorna o procedimento correspondente; uma consulta sem correspondência informa que
o runbook não foi encontrado.

**Acceptance Scenarios**:

1. **Given** existe um runbook para o serviço solicitado, **When** a pessoa consulta o
   procedimento, **Then** recebe o runbook associado àquele serviço.
2. **Given** não existe runbook para o serviço solicitado, **When** a pessoa consulta o
   procedimento, **Then** recebe um resultado explícito de não encontrado, sem outro runbook
   ser apresentado como substituto.

## Edge Cases

- Reexecutar a carga inicial não duplica registros nem altera incidentes criados ou resolvidos
  durante a operação.
- Um valor fora dos domínios fechados de tier, severidade ou status é rejeitado e não persiste.
- Tentar resolver um incidente inexistente retorna o resultado de não encontrado sem criar
  outro registro.
- Uma consulta de runbook para serviço desconhecido informa que não há procedimento disponível.
- O armazenamento temporário de testes não compartilha dados com outra instância ou execução.
- Um incidente aberto pode ter `resolved_at` e `summary` nulos; a resolução registra a data e
  permite um resumo anulável.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O OpsPilot MUST preservar serviços, alertas, incidentes e runbooks entre
  inicializações do runtime.
- **FR-002**: O conjunto persistido MUST refletir os dados do domínio para serviços, alertas,
  incidentes e runbooks. Serviços MUST incluir `tier` obrigatório, limitado a `tier-1`,
  `tier-2` e `tier-3`. Incidentes MUST incluir `resolved_at` e `summary`, ambos anuláveis.
- **FR-003**: O arquivo de persistência MUST usar o caminho informado por `OPSPILOT_DB` e, na
  ausência dessa variável, `./data/opspilot.db`. Testes MUST poder usar armazenamento isolado
  em memória.
- **FR-004**: A criação da estrutura de dados MUST ser repetível sem falhar nem apagar dados
  existentes. Campos de domínio fechado MUST rejeitar valores fora de seus conjuntos válidos:
  tier (`tier-1`, `tier-2`, `tier-3`); severidade de alerta (`critical`, `high`, `medium`,
  `low`); severidade persistida de incidente (`sev1`, `sev2`, `sev3`, `sev4`); status de alerta
  (`firing`, `resolved`); e status de incidente (`open`, `resolved`).
- **FR-005**: Serviços existentes MUST manter sua identidade e os consumidores atuais MUST
  continuar funcionando depois que o campo `tier` for incluído nos dados, schemas e fixtures.
- **FR-006**: Toda consulta ou alteração persistente MUST usar parâmetros vinculados; valores
  externos não podem ser concatenados ao comando de consulta.
- **FR-007**: Entradas de severidade de incidente MUST aceitar `sev1`, `sev2`, `sev3` e `sev4`.
  Para compatibilidade, entradas legadas MUST ser convertidas antes da persistência:
  `critical` → `sev1`, `high` → `sev2`, `warning` e `medium` → `sev3`, `low` → `sev4`.
  A severidade `sev2` permanece inalterada.
- **FR-008**: A carga do cenário Mercadinho MUST ser idempotente e conter os cinco serviços e
  seis alertas do cenário mock existente, sendo três alertas `firing` e três `resolved`, além
  de runbooks para `checkout`, `payments` e `auth`. Cada serviço MUST ter um dos tiers válidos.
- **FR-009**: A tool `list_incidents` MUST aceitar `open`, `resolved` ou `all`, usando `open`
  quando o filtro for omitido.
- **FR-010**: A tool de consulta de runbook MUST receber um serviço e retornar o procedimento
  correspondente ou uma resposta explícita de não encontrado.
- **FR-011**: O runtime principal MUST usar o armazenamento persistente; os cenários de teste e
  benchmark MUST poder usar o armazenamento em memória para resultados isolados e reproduzíveis.
- **FR-012**: Dados locais gerados pelo runtime sob `data/` MUST ficar fora do controle de
  versão.
- **FR-013**: As descrições das tools MUST cumprir seis regras: identificar a finalidade;
  dizer quando usar; declarar pré-condições; explicar todos os campos de entrada; declarar
  enumerações e valores padrão; e informar o resultado ou efeito esperado. A descrição de
  `open_incident` MUST esclarecer quando abrir um incidente, diferenciando a ação de consultas
  de alertas ou de estado.
- **FR-014**: Cada campo de schema de tool MUST ter uma descrição própria e valores de domínio
  fechado MUST ser representados como enumerações válidas.
- **FR-015**: Testes MUST cobrir inicialização e carga idempotentes, abertura/listagem/resolução
  de incidentes, filtros, rejeição de valores inválidos e consultas de runbook. Os testes das
  tools existentes MUST executar com armazenamento em memória e cobrir a compatibilidade das
  severidades legadas.
- **FR-016**: O benchmark MUST continuar reproduzível com seus cenários de armazenamento em
  memória, sem depender de dados operacionais persistidos entre execuções.

### Key Entities *(include if feature involves data)*

- **Serviço**: unidade operacional identificada por slug, com nome e tier (`tier-1`, `tier-2`
  ou `tier-3`).
- **Alerta**: evento de monitoramento associado a um serviço, com chave de semente, estado,
  severidade e título.
- **Incidente**: registro operacional associado a um serviço, com título, severidade, estado,
  criação e, quando aplicável, resolução e resumo.
- **Runbook**: procedimento de resposta associado ao identificador de um serviço.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em todos os testes de aceitação de reinicialização, 100% dos registros gravados
  antes do encerramento estão disponíveis após a inicialização seguinte, com os mesmos estados.
- **SC-002**: Duas cargas consecutivas do cenário Mercadinho resultam exatamente em cinco
  serviços, seis alertas (três `firing`, três `resolved`) e um runbook para cada um dos três
  serviços esperados, sem duplicatas.
- **SC-003**: As três opções de filtro de incidentes retornam 100% dos registros do estado
  solicitado e nenhum registro de estado incompatível; sem filtro, somente incidentes abertos
  são retornados.
- **SC-004**: Todas as consultas de runbook cobertas pelos testes retornam o procedimento do
  serviço solicitado ou um resultado explícito de não encontrado, sem substituição silenciosa.
- **SC-005**: Todos os testes de persistência e das tools executam em armazenamento isolado; a
  suíte existente de tools e o benchmark permanecem reproduzíveis sem depender do banco local.
- **SC-006**: Em uma demonstração de aceitação, a pessoa de plantão consegue consultar alertas,
  abrir e resolver incidentes, filtrar incidentes e consultar runbooks sem acessar diretamente
  o armazenamento.

## Assumptions

- O cenário Mercadinho usa os cinco serviços e os seis alertas existentes em
  `data/opspilot.json`; runbooks são acrescentados para os identificadores `checkout`,
  `payments` e `auth`.
- A carga idempotente não remove nem redefine incidentes criados ou alterados durante a
  operação.
- A consulta de runbook aceita o slug do serviço, e uma correspondência ausente é apresentada
  explicitamente, sem escolher um procedimento aproximado.
- O código atual contém um contrato `IncidentStore`, mas não um contrato chamado `OpsStore`;
  a implementação deverá alinhar o contrato de persistência ao conjunto de operações desta
  feature sem quebrar os consumidores existentes.
- Os serviços atuais devem ser mantidos com seus identificadores; cada fixture de serviço
  receberá um tier válido. Esta feature não altera a ordem nem a identidade dos serviços.
- As severidades de incidente legadas não tinham mapeamento implementado; a conversão definida
  nos requisitos mantém compatibilidade para `critical`, `high`, `warning`, `medium` e `low`.
