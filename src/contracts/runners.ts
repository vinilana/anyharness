// Owner: harness-contracts
// Adapter pattern that lets contract.spec.validate dispatch to sensors/judges
// without taking a hard dependency on their internals.

import type { SensorOutput } from '../shared/schemas/sensor-output.js';
import type { SensorRunInput } from '../shared/schemas/tools/sensors.js';
import type { JudgeReviewInput } from '../shared/schemas/tools/judges.js';
import type { HarnessPaths } from '../storage/paths.js';
import { handleSensorRun } from '../sensors/index.js';
import { handleJudgeReview, type LlmRunner } from '../judges/index.js';

export interface CheckRunners {
  sensor: (input: SensorRunInput) => Promise<SensorOutput>;
  judge: (input: JudgeReviewInput) => Promise<SensorOutput>;
}

export function defaultRunners(
  paths: HarnessPaths,
  llmRunner: LlmRunner,
): CheckRunners {
  return {
    sensor: (input) => handleSensorRun(paths, input),
    judge: (input) => handleJudgeReview(paths, llmRunner, input),
  };
}
