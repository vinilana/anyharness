// Owner: harness-test-engineer
// Contract validate + task lifecycle. Drives the handlers directly with a
// mock CheckRunners so we never shell out to a real sensor or call the LLM.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  handleContractSpecValidate,
  handleContractTaskComplete,
  handleContractTaskNext,
  type CheckRunners,
} from '../../src/contracts/index.js';
import { harnessPaths, type HarnessPaths } from '../../src/storage/paths.js';
import type { SensorOutput } from '../../src/shared/schemas/sensor-output.js';
import { makeTempHarness, type TempHarness } from '../mocks/harness-tmp.js';

const SPEC_BODY = `id: signup-spec
title: User signup MVP
acceptanceCriteria:
  - "POST /auth/signup returns 200"
checks:
  - kind: sensor
    id: tsc
tasks:
  - id: signup-handler
    description: Implement /auth/signup handler
`;

function passingTscOutput(): SensorOutput {
  return {
    tool: 'tsc',
    regulation: 'maintainability',
    passed: true,
    summary: 'tsc clean',
    inconclusive: false,
    violations: [],
  };
}

describe('contract spec validate + task lifecycle', () => {
  let tmp: TempHarness;
  let paths: HarnessPaths;
  let runners: CheckRunners;

  beforeEach(async () => {
    tmp = await makeTempHarness({
      specs: [{ id: 'signup-spec', body: SPEC_BODY }],
      sensors: [{ id: 'tsc' }],
    });
    paths = harnessPaths(tmp.harnessRoot);
    runners = {
      sensor: async () => passingTscOutput(),
      // Should never be called for this spec — judge keys are absent.
      judge: async () => {
        throw new Error('judge runner must not be invoked');
      },
    };
  });

  afterEach(async () => {
    await tmp.cleanup();
  });

  it('aggregates passing checks into a passing SensorOutput', async () => {
    const out = await handleContractSpecValidate(paths, runners, {
      id: 'signup-spec',
      artifact: 'src/auth/signup.ts',
    });
    expect(out.passed).toBe(true);
    expect(out.regulation).toBe('behaviour');
    expect(out.summary).toContain('1/1 checks passed');
    expect(out.violations).toEqual([]);
  });

  it('walks the task lifecycle: next -> in_progress -> complete -> next null', async () => {
    const first = await handleContractTaskNext(paths, { spec_id: 'signup-spec' });
    expect(first.task).not.toBeNull();
    expect(first.task?.id).toBe('signup-handler');
    expect(first.task?.status).toBe('in_progress');

    const completed = await handleContractTaskComplete(paths, {
      task_id: 'signup-handler',
      evidence: [
        {
          kind: 'sensor_run',
          sensor: 'tsc',
          passed: true,
          timestamp: new Date().toISOString(),
        },
      ],
    });
    expect(completed.task.status).toBe('completed');
    expect(completed.task.evidence).toHaveLength(1);

    const next = await handleContractTaskNext(paths, { spec_id: 'signup-spec' });
    expect(next.task).toBeNull();
  });
});
