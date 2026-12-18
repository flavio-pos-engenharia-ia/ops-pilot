# Feature Specification: Deploy da War Room (`web/`) no GitHub Pages via Actions

**Feature Branch**: `[018-web-pages-deploy]`

**Created**: 2026-12-18

**Status**: Draft

**Input**: User description: "Deploy do web/ no Pages via Actions: upload-pages-artifact + deploy-pages, permissions, README (atualizar)"

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Publicar automaticamente a War Room (`web/`) no GitHub Pages via Actions (Priority: P1)

Como pessoa mantenedora do OpsPilot, quero que cada atualização na branch principal (ou disparo manual pelo GitHub Actions) compile a aplicação web em `web/` e publique o artefato estático no GitHub Pages usando o fluxo oficial de publicação (`upload-pages-artifact` + `deploy-pages`), para que a War Room fique sempre disponível sob `/opspilot/` sem etapas manuais de upload.

**Why this priority**: Automatiza a entrega contínua da interface web, garantindo que o artefato publicado reflita sempre o estado validado do repositório.

**Independent Test**: Acionar o workflow de deploy (via push na branch padrão ou execução manual) ou validar estruturalmente o arquivo de workflow e o build de `web/dist`, confirmando que o artefato gerado contém `index.html` e assets sob `/opspilot/` e é enviado e publicado no ambiente `github-pages`.

**Acceptance Scenarios**:

1. **Given** uma alteração enviada para a branch padrão do repositório (ou disparo manual via `workflow_dispatch`), **When** o workflow de deploy é executado, **Then** ele instala as dependências de `web/`, executa a verificação de tipos, testes e build de produção de `web/` gerando o diretório estático `web/dist`.
2. **Given** o build de `web/` concluído com sucesso, **When** a etapa de empacotamento é executada, **Then** o workflow publica o diretório `web/dist` como artefato oficial do GitHub Pages via `upload-pages-artifact`.
3. **Given** o artefato do GitHub Pages empacotado com sucesso, **When** o job de deploy é executado no ambiente `github-pages`, **Then** o site é publicado via `deploy-pages` e expõe a URL resultante da publicação.

---

### User Story 2 - Garantir permissões mínimas e controle de concorrência no workflow (Priority: P1)

Como pessoa responsável pela segurança e estabilidade do repositório, quero que o workflow de deploy declare explicitamente apenas as permissões mínimas necessárias (`contents: read`, `pages: write`, `id-token: write`) e controle de concorrência para o grupo de deploy do Pages, para evitar permissões excessivas e impedir que deploys simultâneos sobrescrevam uns aos outros fora de ordem.

**Why this priority**: O GitHub Pages via Actions exige `pages: write` e `id-token: write` para autenticação OIDC do `deploy-pages`; declarar permissões mínimas e concorrência controlada evita falhas de autorização e condições de corrida em pushes próximos.

**Independent Test**: Inspecionar o manifesto YAML do workflow e validar via testes automatizados que `permissions` contém exatamente o conjunto mínimo exigido (`contents: read`, `pages: write`, `id-token: write`), que o job de deploy declara o ambiente `github-pages` e que o bloco `concurrency` protege o grupo de publicação sem cancelar um deploy já em andamento.

**Acceptance Scenarios**:

1. **Given** o arquivo de workflow do GitHub Actions criado no repositório, **When** suas permissões são inspecionadas, **Then** o bloco `permissions` declara explicitamente `contents: read`, `pages: write` e `id-token: write`, sem conceder escrita desnecessária ao código-fonte.
2. **Given** dois eventos de deploy disparados em sequência rápida, **When** o segundo evento entra na fila enquanto um deploy está ativo, **Then** a política de concorrência enfileira a execução sem interromper abruptamente o deploy em curso (`cancel-in-progress: false`).

---

### User Story 3 - Documentar no README como usar, executar e publicar a War Room no Pages (Priority: P2)

Como pessoa desenvolvedora ou plantonista chegando ao repositório, quero encontrar no `README.md` instruções claras e atualizadas sobre como rodar a API e a War Room localmente, como configurar a URL da API pela engrenagem quando acessada via GitHub Pages (com CORS) e como ativar/disparar o deploy automático no GitHub Pages, para colocar o OpsPilot em operação sem precisar investigar o código-fonte.

**Why this priority**: A War Room hospedada no GitHub Pages precisa se conectar a uma API do OpsPilot (local ou remota) configurada na engrenagem; sem documentação clara no `README.md`, operadores e avaliadores não sabem como habilitar o Pages no repositório nem como conectar a interface publicada ao backend.

**Independent Test**: Ler o `README.md` na raiz do repositório e confirmar que contém seções claras sobre visão geral do OpsPilot, execução local (API + `web/`), deploy da War Room no GitHub Pages (configuração de *Source: GitHub Actions*, workflow e URL `/opspilot/`) e uso da engrenagem de URL da API + `CORS_ORIGIN`.

**Acceptance Scenarios**:

1. **Given** o `README.md` na raiz do repositório, **When** uma pessoa consulta a seção de War Room e Deploy no GitHub Pages, **Then** encontra instruções passo a passo para habilitar GitHub Pages com fonte **GitHub Actions**, disparar o workflow e acessar a aplicação sob `/opspilot/`.
2. **Given** a War Room aberta a partir do GitHub Pages, **When** o leitor consulta o `README.md` para conectá-la à API, **Then** encontra orientação explícita sobre o ícone de engrenagem para configurar a URL da API, o suporte a CORS (`CORS_ORIGIN`) e o fluxo de aprovação `202` + **"Ver raciocínio"**.

### Edge Cases

- O que acontece se o build, `typecheck` ou testes de `web/` falharem durante o workflow? O job de build falha antes de chamar `upload-pages-artifact`, impedindo que um artefato quebrado seja enviado ou publicado pelo `deploy-pages`.
- O que acontece se o repositório usar `main` ou `master` como branch padrão? O workflow deve contemplar a branch padrão atual do repositório (`master`, podendo incluir `main` se aplicável) e oferecer `workflow_dispatch` para publicação sob demanda a partir de qualquer branch autorizada.
- O que acontece quando a alteração enviada ao repositório não afeta `web/`? O workflow deve permanecer claro quanto ao gatilho (push na branch principal com filtro opcional de caminhos relevantes ou execução manual via `workflow_dispatch`) para evitar deploys desnecessários, mantendo `workflow_dispatch` sempre disponível.
- O que acontece se o `README.md` ainda não existir na raiz do repositório? Ele deve ser criado/atualizado com estrutura completa e coerente com o estado atual do OpsPilot (API, War Room `web/`, comandos e deploy no GitHub Pages), sem incluir segredos ou valores reais de `.env`.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: O repositório MUST conter um workflow do GitHub Actions em `.github/workflows/` dedicado ao build e deploy da War Room (`web/`) no GitHub Pages.
- **FR-002**: O workflow MUST declarar explicitamente as permissões mínimas necessárias: `contents: read`, `pages: write` e `id-token: write`.
- **FR-003**: O workflow MUST configurar controle de concorrência (`concurrency`) no grupo `"pages"` com `cancel-in-progress: false` para evitar corrida entre publicações simultâneas.
- **FR-004**: O workflow MUST disparar automaticamente em push para a branch principal (`master` / `main`) e permitir disparo manual via `workflow_dispatch`.
- **FR-005**: O job de build MUST instalar dependências de `web/` de forma reproduzível (`npm --prefix web ci`), executar `npm --prefix web run typecheck`, `npm --prefix web test` e `npm --prefix web run build` sobre Node.js 24, e empacotar `web/dist` usando a action oficial `actions/upload-pages-artifact`.
- **FR-006**: O job de deploy MUST depender do job de build (`needs: build`), declarar o ambiente `github-pages` com `url: ${{ steps.deployment.outputs.page_url }}` e publicar o artefato usando a action oficial `actions/deploy-pages`.
- **FR-007**: O repositório MUST ter o arquivo `README.md` na raiz criado/atualizado documentando o OpsPilot, a execução local da API e da War Room (`web/`), os scripts principais, a configuração da URL da API pela engrenagem + CORS e o passo a passo de deploy no GitHub Pages via Actions.
- **FR-008**: A entrega MUST incluir verificação automatizada (`node:test`) validando a estrutura e os requisitos obrigatórios do arquivo de workflow (gatilhos, `permissions`, `concurrency`, `upload-pages-artifact` apontando para `web/dist`, `deploy-pages` e `environment: github-pages`) e a presença da documentação essencial no `README.md`.

### Key Entities *(include if feature involves data)*

- **Workflow de Deploy do GitHub Pages**: definição declarativa em `.github/workflows/` contendo gatilhos (`push`, `workflow_dispatch`), bloco `permissions`, bloco `concurrency`, job `build` (validação + build de `web/` + `upload-pages-artifact`) e job `deploy` (`deploy-pages` no ambiente `github-pages`).
- **Artefato Estático da War Room (`web/dist`)**: pacote estático compilado sob `base: "/opspilot/"` contendo `index.html` e assets otimizados prontos para hospedagem no GitHub Pages.
- **Documentação Operacional (`README.md`)**: guia principal do repositório cobrindo execução local, War Room, engrenagem de API/CORS e publicação no GitHub Pages.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: O workflow de deploy em `.github/workflows/` passa em 100% das validações estruturais automatizadas (sintaxe válida, `permissions` mínimas, `concurrency`, `upload-pages-artifact` com `path: web/dist` e `deploy-pages` com `environment: github-pages`).
- **SC-002**: A sequência exata de comandos executada pelo job de build (`npm --prefix web ci`, `typecheck`, `test` e `build`) conclui com sucesso localmente e gera `web/dist/index.html` referenciando assets sob `/opspilot/`.
- **SC-003**: O `README.md` na raiz documenta de forma completa e verificável: execução local da API e da War Room, configuração de GitHub Pages via Actions, uso da engrenagem de URL da API e configuração de CORS, sem expor nenhum segredo.

## Assumptions

- A branch padrão atual do repositório é `master` (confirmado localmente via `git branch --show-current`); o workflow incluirá `master` e `main` no gatilho `push` para funcionar sem ajustes caso a branch padrão no GitHub seja renomeada.
- O repositório no GitHub terá **Settings → Pages → Build and deployment → Source** configurado como **GitHub Actions** (documentado no `README.md`).
- O projeto utiliza Node.js 24 LTS tanto no backend quanto no build de `web/`, conforme definido na Constituição do OpsPilot.
- Como o `README.md` ainda não existe na raiz do repositório, esta feature o criará/atualizará de forma concisa e completa cobrindo o projeto e o deploy da War Room no GitHub Pages.
