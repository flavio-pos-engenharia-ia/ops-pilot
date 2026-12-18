# Feature Specification: Orçamento por Seção de Contexto

**Feature Branch**: `not-created`

**Created**: 2026-12-14

**Status**: Draft

**Input**: User description: "ContextBuilder com orçamento por seção:
src/context/context-builder.ts monta prompt de TODAS as estratégias com teto por seção via env CONTEXT_BUDGET_* : system e mensagem intocáveis, resumo 200, janela 1200 (corta as mais antigas), memórias 300 (corta o menor score). Teste: tetos baixos cortam na ordem certa."

## User Scenarios & Testing *(mandatory)*

### User Story 1 - Manter o contexto dentro dos limites por seção (Priority: P1)

Como operador do OpsPilot, quero limitar separadamente o resumo, o histórico recente e as memórias enviadas ao agente, para controlar o tamanho do contexto sem perder a mensagem atual nem as instruções essenciais.

**Why this priority**: O orçamento por seção controla o crescimento do contexto, preserva o conteúdo mais recente e relevante e evita que uma seção consuma o espaço destinado a outra.

**Independent Test**: Montar entradas conhecidas para resumo, histórico e memórias usando limites baixos; verificar o tamanho de cada seção, quais itens são removidos e que as instruções do sistema e a mensagem atual permanecem idênticas.

**Acceptance Scenarios**:

1. **Given** qualquer estratégia de raciocínio que monte um prompt e limites padrão ou configurados, **When** o contexto é preparado, **Then** os limites aplicáveis são respeitados em cada seção sem depender da estratégia selecionada.
2. **Given** um resumo maior que o orçamento configurado, **When** o contexto é preparado, **Then** o resumo é incluído integralmente sem corte, mesmo que exceda esse orçamento.
3. **Given** um histórico maior que seu limite, **When** o contexto é preparado, **Then** as mensagens históricas mais antigas são removidas primeiro e as recentes permanecem em ordem.
4. **Given** memórias cuja soma ultrapassa seu limite, **When** o contexto é preparado, **Then** as memórias com menor score são removidas primeiro.
5. **Given** qualquer limite baixo ou seção reduzida, **When** o prompt é preparado, **Then** as instruções do sistema e a mensagem atual do usuário permanecem intactas e as demais seções não são alteradas por esse corte.
6. **Given** que nenhuma variável de orçamento foi definida, **When** o contexto é preparado, **Then** são usados os padrões de 200 tokens para resumo, 1200 para histórico recente e 300 para memórias.
7. **Given** uma variável de orçamento negativa ou inválida, **When** a configuração é lida, **Then** o sistema informa qual configuração é inválida e não substitui o valor silenciosamente.
8. **Given** um orçamento igual a zero para uma seção opcional, **When** o contexto é preparado, **Then** essa seção é omitida sem alterar as instruções do sistema ou a mensagem atual.
9. **Given** seções de contexto presentes, **When** o prompt é montado, **Then** elas aparecem na ordem instruções do sistema, resumo, histórico, memórias e mensagem atual do usuário.

### Edge Cases

- Se uma seção estiver vazia, ela continua vazia e não consome orçamento de outras seções.
- Um limite igual a zero remove histórico ou memórias, mas resumo, instruções do sistema e mensagem atual permanecem intactos.
- Um valor de configuração ausente usa o limite padrão da seção correspondente.
- Um valor de configuração inválido ou negativo é rejeitado com indicação clara da configuração problemática; não é substituído silenciosamente por outro limite.
- Se a mensagem atual ou as instruções do sistema forem grandes, elas permanecem completas mesmo que o prompt total ultrapasse a soma dos limites das seções opcionais.
- Empates entre scores de memórias são resolvidos de modo determinístico, preservando a ordem de entrada entre memórias empatadas enquanto as de menor score são removidas primeiro.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: Toda estratégia de raciocínio que monte o prompt MUST aplicar os mesmos limites por seção.
- **FR-002**: O sistema MUST permitir configurar limites independentes para resumo, histórico recente e memórias por meio de `CONTEXT_BUDGET_SUMMARY`, `CONTEXT_BUDGET_WINDOW` e `CONTEXT_BUDGET_MEMORIES`, respectivamente.
- **FR-003**: Quando não houver configuração explícita, o sistema MUST aplicar os limites padrão de 200 tokens para resumo, 1200 para histórico recente e 300 para memórias.
- **FR-004**: Os limites MUST ser tratados como orçamentos independentes; espaço não utilizado por uma seção MUST NOT aumentar o limite de outra.
- **FR-005**: O sistema MUST preservar integralmente as instruções do sistema e a mensagem atual do usuário, sem contabilizá-las nos limites das seções opcionais nem cortá-las para atender a esses limites.
- **FR-006**: O resumo MUST permanecer integralmente inalterado, mesmo quando exceder seu orçamento; seu conteúdo MUST NOT ser cortado nem omitido por esse limite.
- **FR-007**: Quando o histórico exceder seu orçamento, o sistema MUST remover mensagens começando pelas mais antigas e MUST preservar a ordem das mensagens mantidas.
- **FR-008**: Quando as memórias excederem seu orçamento, o sistema MUST remover primeiro as memórias com menor score; em caso de empate, MUST preservar a ordem relativa entre as memórias empatadas.
- **FR-009**: Os limites MUST aceitar inteiros não negativos; valores negativos ou inválidos MUST produzir um erro claro que identifique a configuração inválida.
- **FR-010**: Testes MUST demonstrar que limites baixos reduzem histórico e memórias na ordem especificada, preservam integralmente resumo, instruções e mensagem atual e mantêm os limites independentes em todas as estratégias.
- **FR-011**: O prompt MUST montar as seções na ordem instruções do sistema, resumo, histórico, memórias e mensagem atual do usuário.

### Key Entities *(include if feature involves data)*

- **Seção de contexto**: parte do prompt correspondente a instruções do sistema, mensagem atual, resumo, histórico recente ou memórias, com regra própria de preservação ou redução.
- **Orçamento de seção**: limite de tokens aplicável ao resumo, histórico recente ou memórias, definido pelo padrão ou configuração do operador.
- **Memória pontuada**: item de memória acompanhado de score usado para determinar a ordem de remoção quando o orçamento é excedido.

## Success Criteria *(mandatory)*

### Measurable Outcomes

- **SC-001**: Em 100% dos testes, cada estratégia respeita os limites configurados de histórico recente e memórias (defaults de 1200 e 300 tokens); o resumo mantém seu default de 200 como orçamento informativo, sem ser cortado nem omitido quando o exceder.
- **SC-002**: Em 100% dos testes, o texto das instruções do sistema e da mensagem atual é idêntico antes e depois da aplicação dos limites.
- **SC-003**: Quando o histórico excede seu orçamento, todas as remoções começam pela mensagem histórica mais antiga e as mensagens restantes mantêm sua ordem original.
- **SC-004**: Quando as memórias excedem seu orçamento, as remoções ocorrem em ordem crescente de score, com desempate determinístico pela ordem de entrada.
- **SC-005**: Em todos os testes com limites baixos, ajustar o limite de uma seção não reduz nem aumenta o conteúdo de nenhuma outra seção.
- **SC-006**: Operadores conseguem configurar os orçamentos por seção; histórico e memórias são limitados separadamente, enquanto resumo, instruções e mensagem atual permanecem intactos, conforme verificado nos cenários de aceitação.
- **SC-007**: Em 100% dos testes, as seções aparecem no prompt na ordem instruções do sistema, resumo, histórico, memórias e mensagem atual.

## Assumptions

- Os valores 200, 1200 e 300 são os limites padrão quando as variáveis de ambiente correspondentes não estiverem definidas.
- As variáveis de ambiente correspondem às seções resumo (`CONTEXT_BUDGET_SUMMARY`), histórico recente (`CONTEXT_BUDGET_WINDOW`) e memórias (`CONTEXT_BUDGET_MEMORIES`).
- Os orçamentos representam tokens estimados segundo a mesma convenção de medição já usada para o contexto no projeto; não são garantia de contagem exata do provedor.
- O resumo usa `cut: "never"`: o valor 200 é informativo e o texto é preservado integralmente mesmo que ultrapasse esse orçamento.
- Uma memória é mantida ou removida como item inteiro; não se fragmenta o conteúdo de uma memória para caber no orçamento.
- As instruções do sistema e a mensagem atual são invariantes e ficam fora dos orçamentos das seções opcionais, mesmo quando isso faz o prompt completo superar esses limites.
- Limites zero são válidos para remover integralmente histórico ou memórias, sem afetar resumo, instruções do sistema ou mensagem atual.
