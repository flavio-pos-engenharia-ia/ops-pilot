# Quickstart & Validation Guide: War Room Web do OpsPilot (`017-web-war-room`)

**Date**: 2026-12-18
**Spec**: [spec.md](./spec.md) | **Contracts**: [war-room-and-http-api.md](./contracts/war-room-and-http-api.md) | **Data Model**: [data-model.md](./data-model.md)

## Pré-requisitos

- Node.js 24 LTS e `npm`.
- Variáveis de ambiente configuradas conforme `.env.example` (nunca versionar nem expor `.env`).
- Banco local inicializado opcionalmente com `npm run seed` para dados de demonstração do plantão (`./data/opspilot.db`).

## 1. Instalação de Dependências

Na raiz do repositório (backend) e no subprojeto `web/` (War Room):

```sh
npm install
npm --prefix web install
```

## 2. Gates Automatizados de Qualidade (Sem Rede Externa)

Todos os comandos abaixo devem passar antes de qualquer commit:

```sh
# Backend: verificação de tipos + suíte completa (incluindo CORS e fluxo 202 de aprovação)
npm run typecheck
npm test

# Frontend (web/): verificação de tipos + testes unitários/contratos/renderização + build sob /opspilot/
npm --prefix web run typecheck
npm --prefix web test
npm --prefix web run build
```

*(Scripts equivalentes também ficam disponíveis na raiz via `npm run web:typecheck`, `npm run web:test` e `npm run web:build`).*

## 3. Execução Local Ponta a Ponta (War Room + API com CORS)

Em um terminal, inicie a API do OpsPilot (padrão `http://localhost:3000`):

```sh
npm run dev
```

Em outro terminal, inicie o servidor Vite da War Room (servido sob `/opspilot/`):

```sh
npm --prefix web run dev
```

Acesse no navegador:

```text
http://localhost:5173/opspilot/
```

## 4. Cenários de Validação Manual

1. **Base `/opspilot/` e Empty State**:
   - Ao abrir `http://localhost:5173/opspilot/`, confirme que o estado inicial orientativo apresenta o propósito da War Room e atalhos rápidos acionáveis, sem áreas vazias sem explicação.
2. **Engrenagem (URL da API) e CORS**:
   - Clique no ícone de **Engrenagem** no cabeçalho, valide que URLs inválidas são bloqueadas com mensagem clara, salve `http://localhost:3000` (mesmo rodando em porta distinta `5173`), recarregue a página e confirme que a URL permanece persistida.
3. **Chat `200` + "Ver raciocínio" tipado**:
   - Envie uma consulta operacional (ex.: *"Quais alertas estão ativos agora?"*).
   - Verifique a resposta, as métricas em fonte monoespaçada tabular e clique em **"Ver raciocínio"**.
   - Confirme que o painel busca/exibe os eventos do trace (`context`, `route`, `action`, `observation`, `answer`, etc.) ordenados por `sequence` com layout específico para cada tipo.
4. **Fluxo `202` → Cartão Aprovar / Negar**:
   - Solicite uma ação mutável (ex.: *"Abra um incidente sev1 para o serviço checkout com título Falha no gateway"*).
   - Confirme que a resposta `202` vira imediatamente um cartão com resumo, argumentos e botões **Aprovar** e **Negar**.
   - Clique em **Aprovar** (ou **Negar**) e verifique que os botões ficam bloqueados durante o envio, o cartão atualiza para o estado decidido e a resposta final do copiloto entra na conversa com seu próprio trace consultável.
5. **Dark Mode e Acessibilidade**:
   - Alterne entre tema Claro e Escuro e navegue todo o fluxo apenas com `Tab`, `Shift+Tab`, `Enter`, `Espaço` e `Escape` (para fechar a engrenagem), verificando foco `:focus-visible` nítido e contraste legível em todas as superfícies.
