// Owner: harness-test-engineer
// Deterministic mock implementation of the LlmRunner interface used by the
// judges layer. Tests inject these so suites stay fast, offline, and free of
// ANTHROPIC_API_KEY dependencies.

import type {
  LlmRunOptions,
  LlmRunResult,
  LlmRunner,
} from '../../src/judges/llm-runner.js';
import type { SensorOutput } from '../../src/shared/schemas/sensor-output.js';

export type Responder = (prompt: string, opts: LlmRunOptions) => string;

export class MockLlmRunner implements LlmRunner {
  public readonly calls: Array<{ prompt: string; opts: LlmRunOptions }> = [];

  constructor(private readonly responder: Responder) {}

  async run(prompt: string, opts: LlmRunOptions): Promise<LlmRunResult> {
    this.calls.push({ prompt, opts });
    const text = this.responder(prompt, opts);
    return {
      text,
      tokensInput: 100,
      tokensOutput: 50,
      costUsd: 0.001,
      latencyMs: 1,
    };
  }
}

/** Always return the same string regardless of prompt. */
export function staticResponder(text: string): Responder {
  return () => text;
}

/** Return JSON.stringify(out) — the judges layer will parse it as SensorOutput. */
export function validResponder(out: SensorOutput): Responder {
  const payload = JSON.stringify(out);
  return () => payload;
}

/** Pre-baked passing spec-adherence judgement. */
export const passingSpecAdherence: SensorOutput = {
  tool: 'spec-adherence',
  regulation: 'behaviour',
  passed: true,
  summary: 'Artifact satisfies all acceptance criteria.',
  inconclusive: false,
  violations: [],
};

/** Pre-baked failing spec-adherence judgement with one violation. */
export const failingSpecAdherence: SensorOutput = {
  tool: 'spec-adherence',
  regulation: 'behaviour',
  passed: false,
  summary: 'Artifact misses one acceptance criterion.',
  inconclusive: false,
  violations: [
    {
      severity: 'error',
      what: 'Missing /auth/signup handler',
      why: 'Spec acceptance criterion #1 not implemented.',
      remediation: 'Add a POST handler that returns 200 when email is provided.',
      filesAffected: [],
      linesAffected: [],
    },
  ],
};
