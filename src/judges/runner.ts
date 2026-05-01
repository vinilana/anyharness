// Owner: harness-judges
// Orchestrates judge.review: load rubric -> render prompt -> call LLM ->
// validate JSON output -> append cost log. SPEC §3, §4, §7, §8, §9.

import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { SensorOutput } from '../shared/schemas/sensor-output.js';
import type { JudgeReviewInput } from '../shared/schemas/tools/judges.js';
import type { HarnessPaths } from '../storage/paths.js';
import { loadRubric, type LoadedRubric } from './rubric-loader.js';
import type { LlmRunner } from './llm-runner.js';

export class RubricNotFoundError extends Error {
  constructor(public readonly rubricId: string) {
    super(`rubric '${rubricId}' not found in .harness/judges/`);
    this.name = 'RubricNotFoundError';
  }
}

interface CostLogEntry {
  rubric: string;
  timestamp: string;
  tokensInput: number;
  tokensOutput: number;
  latencyMs: number;
  costUsd: number;
  passed: boolean | null;
  inconclusive: boolean;
}

function renderPrompt(
  body: string,
  bindings: { target: string; spec?: string; schema?: string },
): string {
  return body
    .replaceAll('<<<TARGET>>>', bindings.target)
    .replaceAll('<<<SPEC>>>', bindings.spec ?? '(no spec provided)')
    .replaceAll('<<<SCHEMA>>>', bindings.schema ?? '(no schema provided)');
}

function tryParseJson(text: string): unknown | null {
  // Try direct parse first.
  const direct = safeJson(text);
  if (direct !== undefined) return direct;
  // Strip code fences if present.
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced && fenced[1]) {
    const v = safeJson(fenced[1]);
    if (v !== undefined) return v;
  }
  // Last resort: extract first {...} block.
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start !== -1 && end !== -1 && end > start) {
    const v = safeJson(text.slice(start, end + 1));
    if (v !== undefined) return v;
  }
  return null;
}

function safeJson(s: string): unknown | undefined {
  try {
    return JSON.parse(s);
  } catch {
    return undefined;
  }
}

function inconclusiveOutput(
  rubricId: string,
  regulation: SensorOutput['regulation'],
  reason: string,
  summary: string,
): SensorOutput {
  return {
    tool: rubricId,
    regulation,
    passed: false,
    summary,
    inconclusive: true,
    inconclusiveReason: reason,
    violations: [],
  };
}

async function readSpecContent(
  paths: HarnessPaths,
  specId: string,
): Promise<string | null> {
  const resolved = await paths.resolveSpecFile(specId);
  if (!resolved) return null;
  return fs.readFile(resolved, 'utf8');
}

async function appendCostLog(
  paths: HarnessPaths,
  entry: CostLogEntry,
): Promise<void> {
  try {
    await fs.mkdir(path.dirname(paths.local.judgeCosts), { recursive: true });
    await fs.appendFile(paths.local.judgeCosts, JSON.stringify(entry) + '\n', 'utf8');
  } catch {
    // Cost log is best-effort; never block judge result on log failure.
  }
}

const DEFAULT_MAX_OUTPUT_TOKENS = 2000;
const DEFAULT_TARGET_MAX_LINES = 2000;

export interface ReviewWithJudgeOptions {
  /**
   * If true, skip the input-line guard (caller already chunked).
   */
  skipTargetSizeGuard?: boolean;
}

export async function reviewWithJudge(
  paths: HarnessPaths,
  runner: LlmRunner,
  input: JudgeReviewInput,
  options: ReviewWithJudgeOptions = {},
): Promise<SensorOutput> {
  const rubric = await loadRubric(paths, input.rubric_id);
  if (!rubric) throw new RubricNotFoundError(input.rubric_id);

  const regulation = rubric.frontmatter.regulation;

  // Guard: oversized targets get a graceful inconclusive (SPEC §7 Princípio 6).
  if (!options.skipTargetSizeGuard) {
    const lines = input.target.split(/\r?\n/).length;
    if (lines > DEFAULT_TARGET_MAX_LINES) {
      const out = inconclusiveOutput(
        rubric.frontmatter.id,
        regulation,
        'target_too_large',
        `Target is ${lines} lines (>${DEFAULT_TARGET_MAX_LINES}); chunk before review.`,
      );
      await appendCostLog(paths, {
        rubric: rubric.frontmatter.id,
        timestamp: new Date().toISOString(),
        tokensInput: 0,
        tokensOutput: 0,
        latencyMs: 0,
        costUsd: 0,
        passed: null,
        inconclusive: true,
      });
      return out;
    }
  }

  let specContent: string | undefined;
  if (input.spec_id) {
    const content = await readSpecContent(paths, input.spec_id);
    if (content === null) {
      return inconclusiveOutput(
        rubric.frontmatter.id,
        regulation,
        'spec_not_found',
        `Spec '${input.spec_id}' not found in .harness/contracts/specs/.`,
      );
    }
    specContent = content;
  }

  const prompt = renderPrompt(rubric.body, {
    target: input.target,
    ...(specContent !== undefined ? { spec: specContent } : {}),
    ...(rubric.schemaJsonRaw !== undefined ? { schema: rubric.schemaJsonRaw } : {}),
  });

  const model = input.model ?? rubric.frontmatter.model;
  const maxTokens =
    rubric.frontmatter.budget?.maxTokensOutput ?? DEFAULT_MAX_OUTPUT_TOKENS;

  return runWithRetryAndLog(paths, runner, rubric, {
    prompt,
    model,
    maxTokens,
  });
}

interface RunArgs {
  prompt: string;
  model: string;
  maxTokens: number;
}

async function runWithRetryAndLog(
  paths: HarnessPaths,
  runner: LlmRunner,
  rubric: LoadedRubric,
  args: RunArgs,
): Promise<SensorOutput> {
  const regulation = rubric.frontmatter.regulation;
  const rubricId = rubric.frontmatter.id;
  const timestamp = new Date().toISOString();

  let totalInput = 0;
  let totalOutput = 0;
  let totalLatency = 0;
  let totalCost = 0;

  let firstText: string | null = null;
  let parsed: unknown | null = null;
  let providerError: string | null = null;

  try {
    const first = await runner.run(args.prompt, {
      model: args.model,
      maxTokens: args.maxTokens,
      temperature: 0,
    });
    totalInput += first.tokensInput;
    totalOutput += first.tokensOutput;
    totalLatency += first.latencyMs;
    totalCost += first.costUsd;
    firstText = first.text;
    parsed = tryParseJson(first.text);
  } catch (err) {
    providerError = (err as Error).message ?? 'unknown_provider_error';
  }

  // 1 corrective retry if first attempt produced unparseable JSON.
  if (parsed === null && firstText !== null && providerError === null) {
    const retryPrompt =
      args.prompt +
      '\n\n---\n\nYour previous response was not valid JSON:\n' +
      firstText +
      '\n\nReturn ONLY the JSON object matching the schema. No prose, no code fences.';
    try {
      const second = await runner.run(retryPrompt, {
        model: args.model,
        maxTokens: args.maxTokens,
        temperature: 0,
      });
      totalInput += second.tokensInput;
      totalOutput += second.tokensOutput;
      totalLatency += second.latencyMs;
      totalCost += second.costUsd;
      parsed = tryParseJson(second.text);
    } catch (err) {
      providerError = (err as Error).message ?? 'unknown_provider_error';
    }
  }

  let output: SensorOutput;

  if (providerError !== null) {
    output = inconclusiveOutput(
      rubricId,
      regulation,
      'provider_error',
      `LLM provider error: ${providerError}`,
    );
  } else if (parsed === null) {
    output = inconclusiveOutput(
      rubricId,
      regulation,
      'invalid_json',
      'Judge response was not valid JSON after 1 retry.',
    );
  } else {
    // Inject required identity fields if model omitted them, then validate.
    const candidate = coerceIdentity(parsed, rubricId, regulation);
    const result = SensorOutput.safeParse(candidate);
    if (result.success) {
      output = result.data;
    } else {
      output = inconclusiveOutput(
        rubricId,
        regulation,
        'schema_invalid',
        `Judge response failed schema validation: ${result.error.message}`,
      );
    }
  }

  await appendCostLog(paths, {
    rubric: rubricId,
    timestamp,
    tokensInput: totalInput,
    tokensOutput: totalOutput,
    latencyMs: totalLatency,
    costUsd: totalCost,
    passed: output.inconclusive ? null : output.passed,
    inconclusive: output.inconclusive,
  });

  return output;
}

function coerceIdentity(
  parsed: unknown,
  rubricId: string,
  regulation: SensorOutput['regulation'],
): unknown {
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return parsed;
  }
  const obj = { ...(parsed as Record<string, unknown>) };
  if (typeof obj['tool'] !== 'string' || obj['tool'].length === 0) {
    obj['tool'] = rubricId;
  }
  if (typeof obj['regulation'] !== 'string') {
    obj['regulation'] = regulation;
  }
  return obj;
}
