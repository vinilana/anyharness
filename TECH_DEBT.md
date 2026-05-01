# Débito técnico — anyharness

Snapshot pós-cleanup dos resíduos legacy da migração **SPEC §15.6** ("judges sem LLM no servidor").

O legacy documentado anteriormente foi removido:

- `tests/mocks/llm-runner.ts` foi apagado.
- `defaultRunners(paths)` não aceita mais o parâmetro `_legacyLlmRunner`.
- `JudgeRubricFrontmatter` agora usa `.strict()` e rejeita chaves antigas como `model:` e `budget:`.
- `contract.spec.validate` usa o helper compartilhado `renderRubric` em vez de manter um mirror local de `renderPrompt`.

Ordem das seções:

1. [TODOs ativos no código](#1-todos-ativos-no-código)
2. [Decisões de comportamento que merecem visibilidade](#2-decisões-de-comportamento-que-merecem-visibilidade)
3. [Comentários que parecem legacy mas são intencionais](#3-comentários-que-parecem-legacy-mas-são-intencionais)
4. [Ordem sugerida de cleanup restante](#4-ordem-sugerida-de-cleanup-restante)

---

## 1. TODOs ativos no código

### 1.1 `src/sensors/runner.ts` — `SteeringEventRecorder` com fallback local

- **Owner natural:** `harness-sessions`.
- **O que está acontecendo:** o módulo declara uma interface local `SteeringEventRecorder` para typecheckar mesmo se `src/sessions/index.ts` ainda não exportar o recorder. O fallback é uma noop.
- **Risco:** baixo, mas significa que sensors podem rodar sem alimentar o steering log se o wiring não chegar até o recorder real.
- **Como fechar:** garantir que `recordSteeringEvent` é exportado de `src/sessions/index.ts` e que `src/sensors/runner.ts` o injeta como recorder default — depois deletar a interface local.

### 1.2 `src/steering/suggest.ts` — heurística `orphan-guide` não implementada

- **Owner natural:** `harness-sessions`.
- **O que está acontecendo:** o `harness.steer.suggest` hoje só implementa as heurísticas `new-rule` e `recurring-judge-flag`. A heurística "guide órfão" (regra que ninguém mais lê) exige rastrear eventos de leitura de guide nas sessões, o que não está modelado.
- **Como fechar:** adicionar um event kind `guide_read` em `SessionEvent`, instrumentar o handler `resources/read` para emitir o evento, e implementar a heurística em `suggest.ts`.

---

## 2. Decisões de comportamento que merecem visibilidade

Não são bugs nem débito — são escolhas de design que ficaram registradas em comentário no código e merecem visibilidade na revisão futura. Documentadas aqui para que ninguém tente "consertar" sem entender a justificativa.

### 2.1 `judge.record` emite `SteeringEvent` mesmo em resultado inválido pelo schema

- **Local:** `src/judges/runner.ts` (`recordJudgeResult`).
- **Comportamento:** quando o `result` enviado pelo cliente falha validação contra `<rubric>.schema.json`, o handler retorna o envelope SPEC §9 com `inconclusive: true` **e ainda assim** grava um SteeringEvent (com `inconclusive: true`).
- **Justificativa registrada no comentário:** registrar toda chamada de `judge.record`, inclusive schema-invalid, evita esconder uma classe de regressões.
- **Por que faz sentido:** o steering log existe para detectar padrões. Se uma rubric começa a produzir vários schema mismatches por semana, isso é sinal de que o prompt está confuso ou o schema está desatualizado — `harness.steer.suggest` precisa enxergar essa frequência.
- **Por que pode ser questionado depois:** alguém vendo o log cru pode achar que `passed: false + inconclusive: true` polui o sinal. Se isso virar problema real, a saída é filtrar **na heurística do suggest**, não no recorder. Manter o registro completo.

### 2.2 `judge.review` **não** emite SteeringEvent

- **Local:** decisão deliberada em §15.6 — confirmada pelos testes em `tests/integration/judges.spec.ts` ("only judge.record emits SteeringEvent").
- **Justificativa:** `judge.review` é fase de preparação (devolve prompt+schema+context). O verdict real chega só em `judge.record`. Logar `review` inflaria o log com eventos sem semântica de avaliação.

---

## 3. Comentários que parecem legacy mas são intencionais

Para evitar grep-falso-positivo em auditorias futuras, registro abaixo as referências textuais a `ANTHROPIC_API_KEY`, `LlmRunner`, etc. que ainda existem no código mas são **intencionais e corretas**.

| Arquivo | Tipo | Observação |
| --- | --- | --- |
| `src/judges/index.ts` | Comentário JSDoc | Nega explicitamente que o pacote tenha `LlmRunner`, `AnthropicRunner` ou `ANTHROPIC_API_KEY`. Documentação intencional da arquitetura pós-§15.6. |
| `tests/integration/judges.spec.ts` | Testes | Testes negativos confirmam que o servidor funciona sem `ANTHROPIC_API_KEY`. Apagar quebraria a cobertura da decisão. |
| `README.md` | Documentação | Afirma que rubrics não carregam `model:` ou `budget:` porque a inferência pertence ao cliente MCP. Isso descreve o contrato atual, não uma tolerância legacy. |

---

## 4. Ordem sugerida de cleanup restante

1. **Wirear o recorder real em `src/sensors/runner.ts`** — tarefa do `harness-sessions`; baixo risco, mas melhora observabilidade do steering log.
2. **Implementar heurística `orphan-guide` em `harness.steer.suggest`** — feature, não bug. Vai junto com o trabalho de instrumentar `guide_read` em sessões.
