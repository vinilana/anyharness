# Mini Spec — Harness MCP

> Cruzamento do modelo da Birgitta (Guides + Sensors, computational vs inferential, 3 categorias de regulação) com uma arquitetura prática em MCP. O objetivo é um servidor único que expõe o **harness inteiro** como protocolo: o agente descobre, executa e aprende com o harness; o humano edita o harness pela mesma surface (steering loop).

---

## 1. Problema

O harness hoje está espalhado:

- Guides em `CLAUDE.md` / `AGENTS.md` / `.cursor/rules`.
- Sensors em linters/type-checkers cada um com sua interface.
- Judges ad-hoc, prompts colados em Slack.
- Sessions isoladas por ferramenta (sem continuidade entre execuções).
- Contracts inexistentes ou viram "prompt solto".

O agente não tem uma superfície única pra **descobrir, executar e aprender** com esse harness — e o humano não tem onde fechar o steering loop. Resultado: cada coding agent reinventa o feedforward/feedback do zero. A própria Birgitta termina o artigo dizendo "feedforward and feedback controls are currently scattered across delivery steps, there's real potential for tooling that helps configure, sync, and reason about them as a system." Esse é o problema.

---

## 2. Solução

Um **MCP server** que expõe o harness inteiro como protocolo:

- O **agente** lê guides, dispara sensors, consulta judges, persiste sessions e cumpre contracts via tools/resources/prompts padronizadas.
- O **humano** edita o harness via mesma supeficie(steering loop).

MCP é o transporte certo: funciona em Claude Code, Cursor, Codex, qualquer agente que fale o protocolo.

### 2.1 Três adições conceituais sobre o modelo da Birgitta

A imagem que serviu de base vai além da Birgitta em três pontos importantes:

1. **Contracts (Specs + Tasks)** ataca o *behaviour harness*, que ela explicitamente chama de "elephant in the room". Spec é o feedforward; Task é a unidade verificável.
2. **Sessions** resolve continuidade entre execuções. É onde o steering loop materializa.
3. **Judges como cidadão de primeira classe**, separados dos sensors computacionais (rápidos, baratos, em todo commit) vs inferenciais (caros, semânticos, sob demanda).

---

## 3. Mapeamento — bloco da imagem → MCP surface


| Bloco                                            | Tipo MCP                | Nome                                                       | Direção                 |
| ------------------------------------------------ | ----------------------- | ---------------------------------------------------------- | ----------------------- |
| **Guides** (Agents.md, Rules, Skills, Subagents) | `resources/`            | `harness://guides/{kind}/{id}`                             | feedforward             |
| **Sensors** (linters, type-check, structural)    | `tools/`                | `sensor.run`, `sensor.list`, `sensor.register`             | feedback computational  |
| **Judges** (rubrics inferenciais)                | `tools/`                | `judge.list`, `judge.review`, `judge.record`               | feedback inferential (cliente avalia) |
| **Sessions**                                     | `tools/` + `resources/` | `session.start`, `session.append`, `session.get`           | estado                  |
| **Contracts → Specs**                            | `resources/` + `tools/` | `harness://contracts/specs/{id}`, `contract.spec.validate` | feedforward (behaviour) |
| **Contracts → Tasks**                            | `tools/`                | `contract.task.next`, `contract.task.complete`             | execução                |
| **Workflow**                                     | `prompts/`              | `workflow.PREVC`, `workflow.bug-fix`                       | orquestração            |
| **Steering loop**                                | `tools/`                | `harness.steer.suggest`                                    | aprendizado             |


---

## 4. Surface mínima do MVP

13 tools, 3 resource kinds, prompts.

```
# Guides (resources)
harness://guides/rules/*
harness://guides/skills/*
harness://guides/subagents/*

# Sensors (tools — computational)
sensor.list(kind?, regulation?)             # regulation: maintainability|fitness|behaviour
sensor.run(id, target)                      # output normalizado pra LLM consumir
sensor.register(id, command, schema)        # human steering

# Judges (tools — inferential, executados pelo cliente MCP)
judge.list(rubric?)
judge.review(rubric_id, target, spec_id?)            # devolve prompt + schema + contexto; NÃO chama LLM
judge.record(rubric_id, target, result, spec_id?)    # cliente entrega a avaliação; servidor valida pelo schema, normaliza e loga

# Sessions (tools)
session.start(workflow, contract_id?)
session.append(session_id, event)
session.get(session_id)

# Contracts (tools + resources)
harness://contracts/specs/{id}
contract.spec.validate(id, artifact)        # checa artefato contra spec
contract.task.next(spec_id)
contract.task.complete(task_id, evidence)

# Steering
harness.steer.suggest()                     # lê log, propõe novos guides

# Workflows (prompts)
workflow.PREVC
workflow.bug-fix
```

### 4.1 Regulation categories (Birgitta)

Toda sensor/judge declara `regulation`:

- `maintainability` — código legível, testável, sem dívida.
- `fitness` — arquitetura saudável (architecture-fitness functions).
- `behaviour` — código faz o que a spec pede (cobertura via judges + Contracts).

Permite filtrar `sensor.list({ regulation: "behaviour" })` e cruzar coverage por categoria.

---

## 5. Princípios de Design

1. **MCP é a única surface.** Tudo que o agente faz com o harness passa por tool/resource/prompt. CLI é conveniência humana, não substituto.
2. **Guides são resources, não prompts.** Conteúdo passivo, lazy-loaded. URIs estáveis em `harness://`.
3. **Sensors e judges são duais.** Computational primeiro (rápido, barato); inferencial quando preciso (semântico).
4. **Contracts atacam behaviour explicitamente.** Spec é feedforward; Task é unidade verificável; `contract.spec.validate` é o teste comportamental.
5. **Sessions persistem o steering loop.** Toda execução de sensor/judge alimenta um log que `harness.steer.suggest` consulta.
6. **Local-first, filesystem-first.** `.harness/` versionável no Git, igual `.context/` do `@dotcontext/cli`. Postgres só se virar SaaS.
7. **Judges são prompt+schema, não LLM caller.** O servidor renderiza a rubric e valida o output contra schema; a inferência é executada pelo cliente MCP que está conectado (Claude Code, Cursor, Codex). Determinismo é responsabilidade do cliente; o servidor garante apenas validação e versionamento do prompt em `.harness/judges/*.md`.
8. **Sem lock-in de agente.** Funciona em Claude Code, Cursor, Codex (qualquer cliente MCP).
9. **Plugável, não monolítico.** Sensor adapters fazem shell-out pra ferramentas existentes (eslint, tsc, semgrep, ArchUnit). Não substitui.
10. **Steering humano é cidadão de primeira classe.** `sensor.register` e `harness.steer.suggest` existem porque o harness evolui.

---

## 6. Storage — `.harness/`

Filesystem, versionado em Git. Estrutura:

```
.harness/
├── guides/
│   ├── rules/
│   │   └── <id>.md
│   ├── skills/
│   │   └── <id>.md
│   └── subagents/
│       └── <id>.md
├── sensors/
│   └── <id>.{yaml,json}             # registro: command, schema, regulation
├── judges/
│   ├── <rubric_id>.md               # prompt versionado
│   └── <rubric_id>.schema.json      # output schema
├── contracts/
│   ├── specs/
│   │   └── <id>.{md,yaml}
│   └── tasks/
│       └── <id>.yaml                # estado de tasks ativas/completas
├── sessions/
│   └── <session_id>.jsonl           # event log append-only
├── workflows/
│   └── <id>.md                      # PREVC, bug-fix, etc.
└── steering/
    └── log.jsonl                    # eventos de sensor/judge consumidos por steer.suggest
```

`.harness/sessions/` e `.harness/steering/log.jsonl` podem ser gitignored ou commitados conforme política do time (default: gitignored em `.harness/.local/`, commitar resto).

---

## 7. Stack

- **TypeScript +** `@modelcontextprotocol/sdk` — match com o stack.
- **Storage:** `.harness/` filesystem (versionável). Postgres só se virar SaaS.
- **Sensor adapters:** shell-out pra ferramentas existentes (eslint, tsc, semgrep, ArchUnit) com wrapper que normaliza output pra LLM consumir.
- **Judges:** prompts em `.harness/judges/*.md` + JSON Schema em `.harness/judges/*.schema.json`. Sem caller de LLM no servidor — a inferência é feita pelo cliente MCP que está conectado, e o servidor apenas valida o output contra o schema da rubric.
- **Transport:** stdio (default; HTTP/SSE futuro).
- **Schema validation:** `zod` em todos os tool inputs/outputs.

---

## 8. Steering Loop (human-in-the-loop)

Toda execução de sensor/judge gera evento no log estruturado (`.harness/steering/log.jsonl`):

```json
{"timestamp": "...", "kind": "sensor", "id": "eslint", "target": "src/x.ts",
 "passed": false, "violations": [...], "regulation": "maintainability"}
```

`harness.steer.suggest()` lê o log e propõe:

> "Esses 3 erros recorreram 7x esta semana, quer adicionar uma rule?"

Humano aprova → vira novo guide em `.harness/guides/rules/`. É o que a Birgitta chama de "iterating on the harness".

---

## 9. Output normalizado de sensor/judge

Tool retorna JSON consumível por LLM (sem stream de stdout cru):

```json
{
  "tool": "<id>",
  "regulation": "maintainability|fitness|behaviour",
  "passed": true,
  "summary": "string curta",
  "inconclusive": false,
  "violations": [
    {
      "severity": "error|warning|info",
      "what": "...",
      "why": "...",
      "remediation": "...",
      "filesAffected": ["..."],
      "linesAffected": [[12, 12]],
      "guideUri": "harness://guides/rules/<id>"
    }
  ]
}
```

`guideUri` permite ao agente puxar o guide via `resources/read`.

---

## 10. Contracts (não-trivial)

`Spec` é a descrição comportamental (feedforward). `Task` é unidade verificável que cumpre parte da spec.

- `harness://contracts/specs/{id}` — resource. Markdown com metadata (acceptance criteria, examples).
- `contract.spec.validate(id, artifact)` — roda checks declarados na spec contra o artefato. **Sensor checks** são executados in-line. **Judge checks** não são inferidos pelo servidor: cada um é devolvido como sub-resultado `pending: requires_agent_review` com o prompt já renderizado, e o agente os resolve via `judge.review` + `judge.record`. O resultado final é agregado quando o agente re-submete (ou anexa as reviews como `evidence` em `contract.task.complete`).
- `contract.task.next(spec_id)` — retorna próxima task a executar (sequencial ou priorizada).
- `contract.task.complete(task_id, evidence)` — marca task como concluída com evidência (output de sensor, judge review registrado via `judge.record`, link de PR, etc.).

Spec format mínimo:

```yaml
id: spec-001
title: "User can sign up with magic link"
acceptanceCriteria:
  - "POST /auth/signup returns 200 with email param"
  - "Email is sent via SES"
checks:
  - kind: sensor
    id: type-check
  - kind: judge
    rubric: spec-adherence
tasks:
  - id: task-001
    description: "Implement /auth/signup handler"
  - id: task-002
    description: "Wire SES sender"
```

---

## 11. Sessions (não-trivial)

Sessão = uma execução do agente conectada a uma task ou workflow.

- `session.start({ workflow?, contract_id? })` — abre sessão, retorna `session_id`.
- `session.append(session_id, event)` — agente registra eventos: `tool_call`, `sensor_run`, `judge_review`, `decision`, `human_intervention`.
- `session.get(session_id)` — retorna histórico para retomada.

Persistência: `.harness/sessions/<id>.jsonl` (append-only). Permite replay e análise.

Sessões alimentam `harness.steer.suggest` indiretamente: padrões em sessões viram sugestões de novos guides.

---

## 12. Critérios de Sucesso (MVP)

1. Servidor MCP roda em stdio em <1s cold start.
2. Cliente MCP de teste consegue: listar guides, ler guide via URI, listar sensors, rodar sensor, executar fluxo `judge.review` → `judge.record`, abrir/anexar/recuperar session, ler/validar spec, pegar task, completar task.
3. `sensor.run` para 3 adapters reais (eslint, tsc, semgrep) com output normalizado.
4. 1 rubric funcional (`spec-adherence`) com prompt versionado e schema; cliente MCP recebe via `judge.review`, executa a review no próprio modelo e registra via `judge.record` com validação por schema.
5. `harness.steer.suggest` retorna sugestões coerentes a partir de log com 20+ eventos.
6. Funciona em Claude Code com `.mcp.json` simples; testado também em Cursor.

---

## 13. Fora do escopo do MVP

- Harness templates por topologia (passo seguinte, depois que 2-3 projetos validarem o core).
- UI web (CLI + MCP bastam pro primeiro round).
- Multi-tenant (começa single-repo, igual o `dotcontext` começou).
- Auth/RBAC.
- Multi-judge ensembling.
- Streaming de output do judge.
- Auto-improvement de prompts.
- Sandbox de `sensor.run`.

---

## 14. Conexão com `@dotcontext`

`anyharness` (este MCP) e `@dotcontext/cli` são complementares e podem coexistir:

- `@dotcontext/cli` é o **feedforward** (guides estáticos em `.context/`).
- `anyharness` é o **feedback + execução** (sensors, judges, contracts, sessions em `.harness/`).

Posicionamento na tese "Contexto é o Novo Código": harness engineering é uma forma específica de context engineering, e o MCP é a surface que torna isso operável. O nome `anyharness` reforça a neutralidade de cliente — funciona em Claude Code, Cursor, Codex ou qualquer agente MCP-compatível.

---

## 15. Decisões Fechadas

1. **Nome do pacote:** `anyharness` (npm name + binary name).
2. **Tool namespace:** sem prefixo no MVP (`sensor.list`, `judge.review`, `contract.spec.validate`, `session.start`). Exceção: `harness.steer.suggest` mantém prefixo `harness.` por convenção da spec.
3. **URI scheme:** `harness://`.
4. `**.harness/sessions/` e `steering/log.jsonl`:** gitignored em `.harness/.local/` por default. Override via config (futuro).
5. **Workflows:** expostos primariamente como `prompts/` MCP (`workflow.PREVC`, `workflow.bug-fix`); também acessíveis como resource `harness://workflows/<id>` para clientes que não suportam `prompts/`.
6. **Judges sem LLM no servidor.** `judge.review` devolve prompt+schema+contexto; o cliente MCP executa a inferência com seu próprio modelo; `judge.record` valida e loga. Sem `ANTHROPIC_API_KEY`, sem default model, sem dependência de `@anthropic-ai/sdk`.

