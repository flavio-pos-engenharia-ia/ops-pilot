---
trigger: glob
globs: "**/web/**"
---

# Diretrizes de Design de Interface (`web/**`)

Estas instruções orientam o design e a implementação da interface web do OpsPilot, garantindo clareza operacional em triagem de alertas, observabilidade e resposta a incidentes.

## 1. Hierarquia Visual

- **Prioridade operacional imediata:** Estruture cada tela para responder, em poucos segundos, o que está acontecendo, qual é a severidade e qual é a próxima ação recomendada.
- **Escala tipográfica definida:** Limite a página a níveis claros de hierarquia (título da vista, cabeçalho de seção, título de card/item, corpo de texto e metadados/timestamps). Evite criar tamanhos intermediários arbitrários.
- **Peso, contraste e dados técnicos:** Diferencie níveis combinando peso (`font-weight`), tamanho e cor de texto (primário, secundário e sutil). Use fonte monoespaçada e `font-variant-numeric: tabular-nums` para IDs de incidente, métricas, latências, contagens de tokens e timestamps.
- **Ênfase semântica contida:** Reserve cores de destaque e badges de alta saturação para estados críticos (ex.: `P1`/`critical`, falhas ativas, ação primária). Uma tela deve ter apenas uma ação primária evidente por contexto.
- **Agrupamento e leitura rápida:** Agrupe informações correlatas em superfícies ou seções bem delimitadas (bordas sutis e espaçamento), evitando excesso de caixas aninhadas ou divisores redundantes.

## 2. Espaçamento em Escala

- **Escala base consistente (4 px / 8 px):** Utilize exclusivamente tokens ou valores derivados da escala `4, 8, 12, 16, 24, 32, 48, 64` px (`0.25rem` a `4rem`). Evite valores mágicos fora da escala (como `7px`, `13px` ou `22px`).
- **Proximidade funcional:** O espaçamento interno de um componente (`padding` e `gap` entre rótulo e valor) deve ser sempre menor que o espaçamento externo entre grupos ou seções distintas.
- **Densidade adequada a operações:** Mantenha tabelas, listas de alertas, traces e logs compactos e escaneáveis (`8px`–`12px` internos), preservando respiro estrutural entre painéis principais (`24px`–`32px`).
- **Alinhamento previsível:** Alinhe blocos em grades (`CSS Grid` / `Flexbox` com `gap` explícito) em vez de empilhar margens isoladas em múltiplos elementos filhos.

## 3. Estados Vazios e de Erro

- **Estados vazios orientativos (Empty States):**
  - Nunca exiba áreas em branco, tabelas sem linhas sem explicação ou apenas `Nenhum dado`.
  - Explique claramente o motivo do estado vazio: ausência de incidentes ativos (estado saudável), conversa ainda não iniciada ou filtro/busca sem correspondência.
  - Ofereça um próximo passo acionável quando aplicável (ex.: limpar filtros, iniciar consulta ao copiloto ou recarregar dados).
- **Estados de erro acionáveis (Error States):**
  - Traduza falhas em mensagens claras em linguagem humana: informe o que falhou, o impacto na tarefa atual e como tentar resolver (ex.: botão **Tentar novamente**, ajuste de entrada ou verificação de conexão).
  - Nunca exponha stack traces brutos, payloads internos não tratados ou segredos na interface; exiba códigos ou IDs de correlação/trace apenas como metadado discreto copiável para diagnóstico.
  - Preserve dados já preenchidos pelo usuário (como prompts ou filtros) quando uma requisição falhar, evitando perda de trabalho.
  - Diferencie erros globais de página, erros parciais de painel/card (sem derrubar o restante da tela) e erros inline de validação de formulário.

## 4. Dark Mode

- **Tokens semânticos de cor:** Nunca utilize cores hexadecimais fixas diretamente nos componentes. Defina e consuma variáveis CSS semânticas (`--bg-canvas`, `--bg-surface`, `--bg-elevated`, `--text-primary`, `--text-secondary`, `--border-subtle`, `--status-critical`, `--status-warning`, `--status-ok`).
- **Suporte nativo e preferência do usuário:** Respeite `prefers-color-scheme: dark` e permita alternância explícita por atributo/classe de tema (ex.: `[data-theme="dark"]`), declarando `color-scheme: light dark` para alinhar scrollbars, inputs e controles nativos.
- **Profundidade por elevação no escuro:** Evite preto puro (`#000000`) como fundo base e branco puro (`#ffffff`) para textos longos. No dark mode, comunique elevação clareando sutilmente as superfícies sobrepostas e usando bordas translúcidas discretas, pois sombras escuras perdem percepção.
- **Cores de alerta calibradas:** Ajuste matizes e fundos de status (erro, alerta, sucesso, info) para que mantenham legibilidade e não vibrem excessivamente sobre fundos escuros.

## 5. Acessibilidade (a11y)

- **HTML semântico em primeiro lugar:** Use elementos nativos apropriados (`<main>`, `<nav>`, `<section>`, `<header>`, `<button>`, `<label>`, `<table>`, `<dialog>`) antes de recorrer a atributos ARIA. Nunca use `<div>` ou `<span>` clicáveis no lugar de `<button>` ou `<a>`.
- **Navegação completa por teclado e foco visível:** Garanta ordem lógica de tabulação, atalhos previsíveis (`Enter`, `Espaço`, `Escape` em modais/popovers) e indicador de foco claramente visível com `:focus-visible` — nunca remova `outline` sem substituto de alto contraste.
- **Contraste mínimo WCAG AA:** Assegure razão de contraste mínima de `4.5:1` para texto normal, `3:1` para texto grande e `3:1` para ícones funcionais, bordas de inputs e controles interativos, tanto no tema claro quanto no escuro.
- **Não dependa apenas de cor:** Sempre combine cor de severidade ou status com rótulo textual, ícone distinto ou padrão visual.
- **Feedback dinâmico e leitores de tela:** Associe todo campo a um `<label>`, forneça `aria-label` para botões apenas com ícone, vincule mensagens de validação via `aria-describedby`/`aria-invalid` e anuncie atualizações assíncronas (respostas do agente, alertas e erros) com regiões `aria-live="polite"` ou `role="alert"`.
- **Movimento reduzido e alvos de toque:** Respeite `@media (prefers-reduced-motion: reduce)` desativando ou simplificando animações não essenciais e mantenha áreas clicáveis confortáveis (mínimo recomendado de `36px`–`44px` em controles interativos).
