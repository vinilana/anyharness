// Owner: harness-contracts
// contract.spec.validate: load spec, run each declared check, aggregate to one
// SensorOutput. SPEC §10. Behaviour regulation by definition.

import { SensorOutput } from '../shared/schemas/sensor-output.js';
import type { Violation } from '../shared/schemas/violation.js';
import type { SpecCheck } from '../shared/schemas/spec.js';
import type { ContractSpecValidateInput } from '../shared/schemas/tools/contracts.js';
import type { HarnessPaths } from '../storage/paths.js';
import { loadSpec } from './spec-loader.js';
import type { CheckRunners } from './runners.js';

export async function validateSpec(
  paths: HarnessPaths,
  runners: CheckRunners,
  input: ContractSpecValidateInput,
): Promise<SensorOutput> {
  const tool = `contract.spec.validate:${input.id}`;

  const spec = await loadSpec(paths, input.id);
  if (spec === null) {
    return SensorOutput.parse({
      tool,
      regulation: 'behaviour',
      passed: false,
      summary: `Spec '${input.id}' not found.`,
      inconclusive: true,
      inconclusiveReason: 'spec_not_found',
      violations: [],
    });
  }

  const results: SensorOutput[] = [];
  for (const check of spec.checks) {
    const result = await runCheck(runners, check, input, spec.id);
    results.push(result);
  }

  const total = results.length;
  const passedCount = results.filter((r) => r.passed === true).length;
  const inconclusiveCount = results.filter((r) => r.inconclusive === true).length;
  const failedCount = results.filter((r) => r.passed === false && !r.inconclusive).length;

  const aggregatePassed = total > 0 && passedCount === total;
  const aggregateInconclusive = !aggregatePassed && failedCount === 0 && inconclusiveCount > 0;

  const violations: Violation[] = results.flatMap((r) => r.violations);

  const summary = total === 0
    ? 'No checks declared on spec.'
    : `${passedCount}/${total} checks passed`;

  const output: SensorOutput = {
    tool,
    regulation: 'behaviour',
    passed: aggregatePassed,
    summary,
    inconclusive: aggregateInconclusive,
    violations,
  };
  if (aggregateInconclusive) {
    const reasons = results
      .filter((r) => r.inconclusive)
      .map((r) => r.inconclusiveReason ?? `${r.tool}_inconclusive`);
    output.inconclusiveReason = reasons.join(', ');
  }

  return SensorOutput.parse(output);
}

async function runCheck(
  runners: CheckRunners,
  check: SpecCheck,
  input: ContractSpecValidateInput,
  specId: string,
): Promise<SensorOutput> {
  if (check.kind === 'sensor') {
    try {
      return await runners.sensor({ id: check.id, target: input.artifact });
    } catch (err) {
      return inconclusiveFromError(`sensor:${check.id}`, err);
    }
  }
  // judge
  try {
    return await runners.judge({
      rubric_id: check.rubric,
      target: input.artifact,
      spec_id: specId,
    });
  } catch (err) {
    return inconclusiveFromError(`judge:${check.rubric}`, err);
  }
}

function inconclusiveFromError(toolId: string, err: unknown): SensorOutput {
  const message = err instanceof Error ? err.message : String(err);
  return SensorOutput.parse({
    tool: toolId,
    regulation: 'behaviour',
    passed: false,
    summary: `Check '${toolId}' could not run.`,
    inconclusive: true,
    inconclusiveReason: message,
    violations: [],
  });
}
