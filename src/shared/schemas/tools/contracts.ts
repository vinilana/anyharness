// Owner: harness-architect — contract.* tool I/O. SPEC §4, §10.
import { z } from 'zod';
import { SensorOutput } from '../sensor-output.js';
import { Task, Evidence } from '../task.js';

export const ContractSpecValidateInput = z.object({
  id: z.string().min(1),
  artifact: z.string().min(1),
});
export type ContractSpecValidateInput = z.infer<typeof ContractSpecValidateInput>;

export const ContractSpecValidateOutput = SensorOutput;
export type ContractSpecValidateOutput = z.infer<typeof ContractSpecValidateOutput>;

export const ContractTaskNextInput = z.object({
  spec_id: z.string().min(1),
});
export type ContractTaskNextInput = z.infer<typeof ContractTaskNextInput>;

export const ContractTaskNextOutput = z.object({
  task: Task.nullable(),
});
export type ContractTaskNextOutput = z.infer<typeof ContractTaskNextOutput>;

export const ContractTaskCompleteInput = z.object({
  task_id: z.string().min(1),
  evidence: z.array(Evidence).min(1),
});
export type ContractTaskCompleteInput = z.infer<typeof ContractTaskCompleteInput>;

export const ContractTaskCompleteOutput = z.object({
  task: Task,
});
export type ContractTaskCompleteOutput = z.infer<typeof ContractTaskCompleteOutput>;
