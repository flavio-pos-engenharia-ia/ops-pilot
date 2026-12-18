# Feature Specification: War Room Web do OpsPilot

**Feature Branch**: `[017-web-war-room]`

**Created**: 2026-12-18

**Status**: Draft

**Input**: User description: "War room web/ (Vite+react+TS) com as instructions de design: chat -> /chat, com "ver raciocínio" abrindo o trace tipado. 202 vira cartão aprovar/negar; engrenagem com URL da API; base /opspilot/ CORS"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Conversar com o copiloto na War Room e inspecionar o raciocínio (Priority: P1)

Como pessoa de plantão operando na War Room web, quero conversar com o OpsPilot em uma sessão contínua e abrir a ação **"Ver raciocínio"** em cada resposta concluída para inspecionar a sequência estruturada de etapas que o agente percorreu, compreendendo como ele chegou ao diagnóstico sem poluir a leitura principal da conversa.

**Why this priority**: É o fluxo central da War Room — permite investigar alertas e incidentes em tempo real com transparência sobre roteamento, ferramentas acionadas, observações, planos, críticas, fallbacks e consumo de contexto.

**Independent Test**: Abrir a War Room em `/opspilot/`, enviar uma mensagem de plantão, receber a resposta concluída com seus indicadores operacionais e acionar **"Ver raciocínio"** para visualizar todas as etapas do atendimento ordenadas e formatadas conforme a categoria de cada evento.

**Acceptance Scenarios**:

1. **Given** a War Room aberta sem mensagens na sessão atual, **When** a tela inicial é exibida, **Then** o plantonista vê um estado vazio orientativo explicando o propósito da sala de guerra e oferecendo sugestões acionáveis para iniciar o atendimento.
2. **Given** o plantonista digita uma mensagem e a envia, **When** o atendimento é concluído com sucesso (`200`), **Then** a resposta do copiloto aparece no histórico da conversa acompanhada de metadados operacionais discretos (como tempo de resposta, modelo utilizado, chamadas e identificador copiável da requisição) e a conversa preserva a continuidade (`conversationId`) nos turnos seguintes.
3. **Given** uma resposta concluída exibida no chat, **When** o plantonista aciona **"Ver raciocínio"**, **Then** abre-se uma visualização estruturada com as etapas do trace em ordem sequencial crescente (`1..N`), exibindo de forma específica cada categoria de etapa (`context`, `route`, `fallback`, `thought`, `plan`, `action`, `observation`, `critique`, `summarize` e `answer`) com nó de origem e detalhes formatados — nunca como um bloco bruto único de texto sem estrutura.
4. **Given** uma falha de comunicação ou indisponibilidade do serviço durante o envio da mensagem ou ao carregar o raciocínio, **When** o erro ocorre, **Then** a interface exibe mensagem clara em linguagem humana com opção de tentar novamente, preserva o rascunho ou a conversa existente e nunca expõe stack traces brutos ou segredos.

---

### User Story 2 - Decidir sobre ações pendentes via cartão de Aprovar ou Negar (Priority: P1)

Como pessoa de plantão, quando uma solicitação ao chat retornar estado pendente de confirmação (`202`), quero visualizar imediatamente na conversa um cartão destacado com os detalhes da ação proposta e os controles **Aprovar** e **Negar**, para autorizar ou recusar operações sensíveis com segurança e rastreabilidade antes que sejam efetivadas.

**Why this priority**: A supervisão humana explícita sobre respostas pendentes (`202`) evita execuções indesejadas em produção e dá ao operador controle direto no próprio fluxo da conversa.

**Independent Test**: Simular uma resposta pendente (`202`) ao enviar uma mensagem na War Room, verificar a renderização do cartão de decisão com resumo da operação proposta e confirmar que tanto **Aprovar** quanto **Negar** enviam a decisão correspondente, desabilitam cliques duplicados e atualizam o estado visual do cartão e da conversa.

**Acceptance Scenarios**:

1. **Given** o plantonista envia uma solicitação que exige confirmação humana, **When** o serviço responde com status `202` (pendente), **Then** a conversa renderiza um cartão de aprovação contendo a descrição/ação proposta, os argumentos ou detalhes relevantes, indicação visual clara de pendência e os botões **Aprovar** e **Negar**.
2. **Given** um cartão de aprovação pendente na conversa, **When** o plantonista aciona **Aprovar** (ou **Negar**), **Then** os botões entram em estado de processamento para impedir submissão duplicada, a decisão é transmitida ao serviço na mesma conversa e o cartão passa a exibir o desfecho registrado (aprovado ou negado) seguido da resposta resultante do copiloto.
3. **Given** uma falha de rede ou erro do serviço ao enviar a decisão de **Aprovar** ou **Negar**, **When** a tentativa falha, **Then** o cartão permanece pendente, informa o erro de forma acionável e reabilita os botões para nova tentativa sem perder o contexto da decisão.

---

### User Story 3 - Configurar a URL da API pela engrenagem, operar sob `/opspilot/` e comunicar entre origens (Priority: P2)

Como pessoa de plantão ou desenvolvedora que acessa a War Room publicada no caminho base `/opspilot/`, quero configurar e persistir o endereço da API pelo ícone de engrenagem e contar com suporte a requisições entre origens distintas no servidor, para apontar a interface para ambientes locais, túneis ou instâncias remotas do OpsPilot sem recompilar a aplicação.

**Why this priority**: Desacopla o cliente web do endereço fixo do backend e garante funcionamento real no navegador quando a interface em `/opspilot/` e a API rodam em portas ou domínios diferentes.

**Independent Test**: Servir/acessar a War Room a partir da base `/opspilot/`, abrir o diálogo da engrenagem, alterar a URL da API para o endereço de uma instância ativa em outra origem, recarregar a página para confirmar a persistência da URL e concluir um ciclo de chat + leitura de raciocínio sem bloqueio de origem cruzada no navegador.

**Acceptance Scenarios**:

1. **Given** a War Room publicada ou executada em modo de desenvolvimento, **When** o usuário acessa a aplicação pelo caminho base `/opspilot/`, **Then** todos os recursos visuais, rotas e interações carregam corretamente sob `/opspilot/`.
2. **Given** o plantonista aciona o botão de engrenagem no cabeçalho da War Room, **When** informa uma URL válida da API e salva (ou restaura o padrão), **Then** a preferência é persistida localmente no navegador, sobrevive a recarregamentos de página e passa a ser utilizada imediatamente nas próximas chamadas da War Room.
3. **Given** o plantonista informa uma URL malformada na engrenagem, **When** tenta salvar, **Then** recebe validação imediata orientando o formato esperado, sem sobrescrever a configuração válida anterior.
4. **Given** a War Room executando em uma origem web distinta da origem da API do OpsPilot, **When** o navegador realiza chamadas de pré-verificação (`OPTIONS`) e requisições às rotas da API (incluindo envio de chat, consulta de trace/requisição e resolução de aprovação, além da leitura do cabeçalho `X-Request-Id`), **Then** o servidor autoriza a comunicação cross-origin e expõe os cabeçalhos necessários ao cliente web.

---

### User Story 4 - Operar com clareza visual, tema escuro e acessibilidade completa (Priority: P2)

Como pessoa de plantão atuando em turnos prolongados (inclusive noturnos) ou utilizando navegação por teclado e tecnologias assistivas, quero que a War Room respeite hierarquia visual clara, espaçamento consistente em escala, dark mode calibrado e acessibilidade completa, para manter leitura rápida e baixa fadiga visual sob pressão operacional.

**Why this priority**: Plantões exigem leitura instantânea de severidade e dados técnicos (timestamps, latências, IDs), conforto em ambiente escuro e operação fluida via teclado.

**Independent Test**: Auditar a interface nos temas claro e escuro, navegar integralmente por teclado (`Tab`, `Shift+Tab`, `Enter`, `Espaço`, `Escape`) passando pelo envio de mensagem, abertura/fechamento de **"Ver raciocínio"**, cartão **Aprovar/Negar** e diálogo da engrenagem, verificando foco visível, contraste mínimo WCAG AA e anúncios semânticos.

**Acceptance Scenarios**:

1. **Given** o sistema operacional do plantonista está em modo escuro (ou o usuário alterna o tema na interface), **When** a War Room é exibida, **Then** todas as superfícies, cartões, traces e alertas utilizam tokens semânticos de cor calibrados para escuro, sem textos ilegíveis, sem preto/branco puros agressivos e com contraste mínimo WCAG AA (`4.5:1` para texto normal e `3:1` para elementos gráficos/controles).
2. **Given** o plantonista navega exclusivamente por teclado, **When** percorre o campo de mensagem, botões de ação, painel **"Ver raciocínio"**, cartão **Aprovar/Negar** e modal/painel da engrenagem, **Then** todos os controles usam elementos semânticos nativos, exibem indicador `:focus-visible` nítido e permitem fechar diálogos/painéis sobrepostos com `Escape`.
3. **Given** dados técnicos exibidos na conversa e no trace (IDs, sequências, contagens de tokens, latências e horários), **When** renderizados na tela, **Then** utilizam tipografia monoespaçada com algarismos tabulares alinhados e espaçamentos estritamente pertencentes à escala visual definida (`4, 8, 12, 16, 24, 32, 48, 64` px).

### Edge Cases

- O que acontece quando a resposta de `/chat` não inclui `trace` embutido no corpo, mas retorna `requestId` (e/ou cabeçalho `X-Request-Id`)? Ao clicar em **"Ver raciocínio"**, a War Room deve buscar o registro completo da requisição em `GET /requests/:id`, exibir estado de carregamento durante a busca e fazer cache local do resultado para reaberturas instantâneas.
- O que acontece se o usuário configurar na engrenagem uma URL da API com barra final duplicada (ex.: `http://localhost:3000/`) ou espaços acidentais? A interface deve higienizar espaços e normalizar barras ao compor os caminhos das rotas (`/chat`, `/requests/:id`, etc.), evitando URLs inválidas como `//chat`.
- Como o sistema lida com uma resposta `202` cujo formato de aprovação possa variar ou faltar campos opcionais, ou com eventos de trace corrompidos/inesperados? A fronteira de dados da War Room deve validar toda resposta recebida antes de renderizar; se o payload violar o contrato esperado, deve apresentar estado de erro controlado no item afetado sem derrubar toda a tela da War Room.
- O que acontece se o plantonista iniciar uma **Nova conversa** enquanto houver histórico ou cartões anteriores na tela? A War Room limpa a sessão ativa (`conversationId`), preserva a URL da API configurada na engrenagem e retorna de forma limpa ao estado inicial orientativo.
- Como a interface se comporta quando `prefers-reduced-motion: reduce` está ativo no dispositivo? Transições de abertura de trace, cartões e diálogos são simplificadas ou instantâneas, sem animações não essenciais.
- O que acontece quando uma requisição falha no envio da mensagem? O texto digitado pelo plantonista ou a possibilidade de reenvio imediato deve ser preservado para evitar retrabalho durante um incidente.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O projeto MUST disponibilizar a aplicação web da War Room no diretório `web/`, configurada para operar sob o caminho base `/opspilot/` tanto em execução local quanto no artefato estático de publicação.
- **FR-002**: A War Room MUST permitir ao operador enviar mensagens para a rota `/chat` mantendo um identificador de usuário consistente na sessão e reutilizando o `conversationId` retornado pelo servidor nos turnos subsequentes da mesma conversa, além de oferecer opção explícita para iniciar uma nova conversa.
- **FR-003**: Para cada resposta concluída (`200`) do copiloto, a War Room MUST exibir a resposta principal, metadados operacionais resumidos (como latência, modelo/chamadas e `requestId`) e o controle **"Ver raciocínio"** para abrir e fechar a inspeção detalhada do trace.
- **FR-004**: Ao acionar **"Ver raciocínio"**, a interface MUST utilizar o `trace` validado já presente na resposta ou, quando ausente, consultar `GET /requests/:id` pelo `requestId` da mensagem, exibindo estados claros de carregamento, vazio ou erro parcial sem comprometer o restante da conversa.
- **FR-005**: A visualização do raciocínio MUST validar e renderizar de forma tipada e distinta cada variante conhecida de evento de trace (`context`, `route`, `fallback`, `thought`, `action`, `observation`, `plan`, `critique`, `summarize` e `answer`), apresentando ordem sequencial (`sequence`), nó (`node`) e atributos próprios de cada tipo.
- **FR-006**: Quando uma chamada ao fluxo de chat retornar status HTTP `202`, a War Room MUST transformar a resposta em um cartão interativo de confirmação pendente na conversa, exibindo os detalhes da ação solicitada e as ações explícitas **Aprovar** e **Negar**.
- **FR-007**: Ao acionar **Aprovar** ou **Negar** em um cartão `202`, a interface MUST impedir cliques concorrentes, enviar a decisão correspondente ao backend vinculada à pendência/conversa, refletir visualmente o estado final decidido (`aprovado` ou `negado`) com eventual resposta subsequente do agente e permitir nova tentativa caso a submissão falhe.
- **FR-008**: Caso o backend precise sustentar ou padronizar o contrato HTTP `202` e a respectiva confirmação/negação para operações que exijam aprovação humana (ou rota/payload dedicado de decisão), o contrato MUST ser validado nas duas pontas (servidor e cliente web) mantendo retrocompatibilidade com os fluxos `200` existentes de `/chat`.
- **FR-009**: A War Room MUST disponibilizar um controle de configurações representado por ícone de engrenagem acessível no cabeçalho, permitindo visualizar, editar, validar, persistir localmente no navegador e restaurar ao valor padrão a URL base da API do OpsPilot.
- **FR-010**: O servidor HTTP do OpsPilot MUST habilitar suporte a CORS para clientes web (incluindo a War Room servida sob `/opspilot/` em outra porta ou origem), respondendo adequadamente a requisições `OPTIONS` (preflight), aceitando os métodos e cabeçalhos JSON utilizados pelo cliente e expondo o cabeçalho `X-Request-Id` para leitura no navegador.
- **FR-011**: Toda a interface em `web/` MUST cumprir integralmente as diretrizes de design do projeto:
  - **Hierarquia visual**: escala tipográfica controlada, uma única ação primária evidente por contexto e fonte monoespaçada com números tabulares para IDs, métricas, contagens e timestamps.
  - **Espaçamento em escala**: uso exclusivo da escala `4, 8, 12, 16, 24, 32, 48, 64` px e alinhamento estrutural consistente.
  - **Estados vazios e de erro**: estados vazios explicativos com próximo passo acionável; erros em linguagem humana com opção de recuperação, preservação de entrada do usuário e zero exposição de stack traces ou dados sensíveis.
  - **Dark mode**: uso exclusivo de tokens semânticos de cor, suporte a `prefers-color-scheme` e alternância de tema com `color-scheme: light dark`, elevação por contraste de superfície no escuro e cores de severidade/status calibradas.
  - **Acessibilidade**: HTML semântico nativo, navegação completa por teclado com `:focus-visible`, contraste mínimo WCAG AA (`4.5:1` texto / `3:1` controles), status nunca dependentes apenas de cor, regiões `aria-live`/`role="alert"` para atualizações assíncronas e respeito a `prefers-reduced-motion`.
- **FR-012**: A solução MUST incluir verificação automatizada cobrindo os contratos tipados de cliente (respostas `200`, `202`, erros e eventos de trace), o comportamento dos fluxos principais da War Room (chat, "Ver raciocínio", cartão Aprovar/Negar e configuração da URL da API) e os cabeçalhos CORS do servidor HTTP, sem depender de provedores externos reais.

### Key Entities *(include if feature involves data)*

- **Sessão de Conversa da War Room**: estado ativo do atendimento no cliente, contendo identificador do operador (`userId`), `conversationId` atual, lista cronológica de entradas (mensagens do operador, respostas concluídas do copiloto, cartões de aprovação pendentes/resolvidos) e rascunho atual.
- **Evento de Trace Tipado**: etapa individual numerada (`sequence`) associada a um nó (`node`) e discriminada por categoria (`context`, `route`, `fallback`, `thought`, `action`, `observation`, `plan`, `critique`, `summarize`, `answer`), com seus respectivos campos estruturados para inspeção em **"Ver raciocínio"**.
- **Pendência de Aprovação (`202`)**: representação de uma ação sensível aguardando decisão humana, contendo identificador da solicitação/pendência, descrição ou ferramenta/argumentos propostos, estado da decisão (`pending`, `submitting`, `approved`, `denied`, `error`) e desfecho retornado após a decisão.
- **Configuração de Conexão da API**: preferência persistida localmente no navegador contendo a URL base normalizada da API do OpsPilot (com opção de retorno ao endereço padrão).

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: A partir da abertura da War Room em `/opspilot/`, um operador consegue configurar a URL da API na engrenagem (se necessário), enviar uma mensagem ao chat, receber a resposta e abrir **"Ver raciocínio"** com todas as etapas estruturadas visíveis em menos de 3 cliques após o envio.
- **SC-002**: Em 100% dos cenários testados com eventos de todas as 10 categorias do contrato de trace, o painel **"Ver raciocínio"** exibe cada etapa na ordem sequencial exata (`1..N`) com rótulo semântico e atributos próprios do tipo, sem recorrer a despejo textual não estruturado para tipos conhecidos.
- **SC-003**: Em 100% das respostas HTTP `202` simuladas nos testes, a interface apresenta o cartão **Aprovar / Negar**, bloqueia envios duplicados enquanto a decisão está em trânsito e reflete corretamente o resultado final aprovado ou negado.
- **SC-004**: Em 100% das chamadas cross-origin simuladas a partir de uma origem distinta da API (incluindo preflight `OPTIONS` e leitura de `X-Request-Id`), o servidor autoriza a requisição sem bloqueio de CORS e mantém 100% dos testes existentes da API aprovados.
- **SC-005**: 100% dos fluxos interativos principais (enviar mensagem, expandir/recolher **"Ver raciocínio"**, decidir em cartão **Aprovar/Negar**, abrir/salvar/fechar configurações da engrenagem e alternar tema) são operáveis exclusivamente por teclado com foco visível e contraste em conformidade com WCAG AA nos temas claro e escuro.

## Assumptions

- A War Room não exige tela de login ou autenticação complexa nesta etapa: um identificador de operador padrão (ex.: plantonista local persistido na sessão/navegador) é utilizado ao enviar mensagens para `/chat`, mantendo foco imediato na resposta a incidentes.
- Quando o usuário ainda não personalizou a URL da API na engrenagem, a War Room utiliza um endereço padrão sensato para desenvolvimento local (como `http://localhost:3000`, ou variável de ambiente pública de build quando definida), podendo ser alterado a qualquer instante pela engrenagem com persistência em `localStorage`.
- Por padrão, a War Room pode consultar o trace sob demanda via `GET /requests/:id` ao clicar em **"Ver raciocínio"** (aproveitando a persistência introduzida na feature `015`) ou consumir `trace` diretamente caso a resposta já o traga embutido, evitando tráfego desnecessário quando o operador não abrir os detalhes.
- Para o fluxo `202` (**Aprovar / Negar**): como o backend atual ainda retorna apenas `200` e códigos de erro em `/chat`, assume-se que o contrato `202` representa uma interrupção de confirmação humana para ações operacionais mutáveis/sensíveis (ou resposta `202` padronizada pelo endpoint de chat/decisão), cujo protocolo exato de ida e confirmação será detalhado e alinhado entre `src/` e `web/` na etapa de planejamento (`/speckit-plan`), garantindo funcionamento ponta a ponta e facilidade de teste isolado no cliente.
- O suporte a CORS no servidor HTTP será permissivo para desenvolvimento local e origens configuráveis (ou origem refletida/padrão seguro sem credenciais sensíveis), expondo explicitamente o cabeçalho `X-Request-Id`.
