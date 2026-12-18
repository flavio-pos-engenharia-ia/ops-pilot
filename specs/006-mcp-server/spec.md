# Feature Specification: Servidor MCP para Operações de Incidentes

**Feature Branch**: `006-mcp-server`

**Created**: 2026-12-06

**Status**: Draft

**Input**: User description: "Disponibilizar as operações de alertas e incidentes do OpsPilot a clientes MCP, reutilizando as regras e a validação existentes, mantendo o canal de comunicação livre de diagnósticos e verificando a descoberta das ferramentas."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Descobrir alertas e ações disponíveis (Priority: P1)

Como pessoa de plantão, quero conectar um cliente compatível e descobrir as ações do
OpsPilot para consultar alertas e operar incidentes, para iniciar a investigação sem
depender de conhecimento interno da aplicação.

**Why this priority**: A descoberta das ações é o ponto de entrada para usar o OpsPilot por
meio de clientes MCP.

**Independent Test**: Iniciar o servidor em uma sessão de protocolo isolada, solicitar a lista
de ferramentas e confirmar que ela contém `list_alerts`, `open_incident` e `resolve_incident`.

**Acceptance Scenarios**:

1. **Given** um cliente compatível inicia uma conexão com o servidor OpsPilot, **When** solicita
   as ferramentas disponíveis, **Then** recebe exatamente as três ferramentas esperadas com
   nomes e descrições utilizáveis.
2. **Given** o servidor está atendendo uma conexão, **When** ele envia mensagens do protocolo,
   **Then** a saída padrão contém somente mensagens do protocolo e os diagnósticos são enviados
   separadamente.

---

### User Story 2 - Consultar alertas (Priority: P1)

Como pessoa de plantão, quero solicitar os alertas disponíveis pelo cliente compatível, para
entender rapidamente o que requer atenção.

**Why this priority**: Consultar alertas é uma ação central e somente de leitura para começar
uma triagem.

**Independent Test**: Invocar `list_alerts` por meio do servidor e confirmar que o resultado
corresponde ao conjunto de alertas disponível no OpsPilot.

**Acceptance Scenarios**:

1. **Given** há alertas disponíveis, **When** a pessoa de plantão solicita `list_alerts`,
   **Then** recebe os alertas retornados pelo OpsPilot.
2. **Given** não há alertas disponíveis, **When** a pessoa de plantão solicita `list_alerts`,
   **Then** recebe um resultado válido que representa a ausência de alertas.

---

### User Story 3 - Abrir e resolver incidentes (Priority: P1)

Como pessoa de plantão, quero abrir um incidente a partir de um alerta e resolver um
incidente existente, para executar o ciclo básico de resposta usando o mesmo estado do
OpsPilot.

**Why this priority**: As ações permitem que o cliente faça mais do que apenas observar e
registre a resposta ao incidente no sistema que já mantém seu estado.

**Independent Test**: Abrir um incidente e depois resolvê-lo por meio do servidor; verificar
que os resultados refletem as alterações observáveis no OpsPilot.

**Acceptance Scenarios**:

1. **Given** existe um alerta elegível, **When** a pessoa de plantão solicita
   `open_incident` com os dados aceitos pelo OpsPilot, **Then** o incidente é aberto e o
   resultado confirma a operação.
2. **Given** existe um incidente resolvível, **When** a pessoa de plantão solicita
   `resolve_incident` com os dados aceitos pelo OpsPilot, **Then** o incidente é resolvido e
   o resultado confirma a operação.
3. **Given** uma solicitação de abertura ou resolução contém dados inválidos, **When** o
   cliente invoca a ferramenta, **Then** recebe um erro explícito e nenhuma alteração inválida
   é aplicada.

### Edge Cases

- Se o servidor não conseguir iniciar ou manter a conexão, a falha deve ser reportada como
  erro de inicialização/conexão e não como uma resposta de sucesso.
- Se a lista de ferramentas for solicitada, ela deve conter as três ações esperadas sem
  duplicatas ou ações não solicitadas.
- Se os dados fornecidos para abrir ou resolver um incidente forem inválidos, a solicitação
  deve falhar sem alterar o estado.
- Diagnósticos emitidos durante inicialização, conexão ou execução não podem corromper as
  mensagens recebidas pelo cliente.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O OpsPilot MUST disponibilizar um servidor MCP identificável como `opspilot` e
  acessível por comunicação stdio.
- **FR-002**: O servidor MUST anunciar as ferramentas `list_alerts`, `open_incident` e
  `resolve_incident`, com descrições e entradas compatíveis com as operações existentes do
  OpsPilot.
- **FR-003**: `list_alerts` MUST retornar os alertas disponíveis no estado atual do OpsPilot.
- **FR-004**: `open_incident` MUST abrir incidentes usando as regras e dados aceitos pelas
  operações existentes do OpsPilot.
- **FR-005**: `resolve_incident` MUST resolver incidentes usando as regras e dados aceitos
  pelas operações existentes do OpsPilot.
- **FR-006**: As ferramentas MUST compartilhar a mesma fonte de estado e os mesmos contratos
  de validação das operações existentes, evitando divergência de comportamento.
- **FR-007**: Solicitações inválidas ou operações malsucedidas MUST produzir resultados de
  erro explícitos e MUST NOT aparentar sucesso nem aplicar alterações inválidas.
- **FR-008**: A saída padrão MUST ser reservada exclusivamente à comunicação do protocolo;
  qualquer diagnóstico MUST ser enviado pela saída de erro.
- **FR-009**: O servidor MUST permitir um teste automatizado de inicialização e descoberta
  que confirme a presença das três ferramentas sem depender de serviços externos.
- **FR-010**: O teste automatizado MUST validar a resposta de listagem de ferramentas e
  verificar que a saída padrão não contém texto de diagnóstico fora do protocolo.

## Key Entities

- **Alerta**: sinal disponível para triagem, fornecido pelo estado atual do OpsPilot.
- **Incidente**: registro operacional que pode ser aberto a partir de uma solicitação válida
  e posteriormente resolvido.
- **Ferramenta MCP**: ação anunciada ao cliente, com nome, descrição, entradas e resultado.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em 100% dos testes de descoberta, o cliente identifica o servidor como
  `opspilot` e encontra exatamente as três ferramentas requeridas.
- **SC-002**: Em 100% dos testes funcionais válidos, a consulta de alertas, a abertura e a
  resolução de incidentes refletem o resultado correspondente no estado atual do OpsPilot.
- **SC-003**: Em 100% dos testes com entradas inválidas, o cliente recebe uma falha explícita
  e nenhuma alteração inválida é aplicada.
- **SC-004**: Em 100% dos testes de protocolo, nenhum diagnóstico ou texto alheio ao protocolo
  aparece na saída padrão.
- **SC-005**: A inicialização e a descoberta das ferramentas podem ser verificadas sem
  depender de serviços externos ou credenciais externas.

## Assumptions

- O nome `opn_incident` no pedido é um erro de digitação e a ferramenta pretendida é
  `open_incident`, em paralelo a `list_alerts` e `resolve_incident`.
- As operações existentes do OpsPilot permanecem a autoridade para estado, validação,
  regras de negócio e formato dos resultados; esta funcionalidade apenas as torna acessíveis
  a clientes MCP.
- A comunicação stdio atende aos clientes MCP previstos nesta versão; outros transports,
  autorização adicional e operações além das três listadas estão fora do escopo.
- O teste de descoberta deve usar um servidor isolado e estado controlado, sem acesso à rede
  pública.
