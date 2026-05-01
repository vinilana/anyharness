// Owner: harness-architect — judge.* tool I/O. SPEC §4, §7.
import { z } from 'zod';
import { Regulation } from '../common.js';
import { SensorOutput } from '../sensor-output.js';

export const JudgeListInput = z.object({
  rubric: z.string().optional(),
});
export type JudgeListInput = z.infer<typeof JudgeListInput>;

export const JudgeListOutput = z.object({
  rubrics: z.array(z.object({
    rubric_id: z.string(),
    regulation: Regulation,
    model: z.string(),
    description: z.string(),
  })),
});
export type JudgeListOutput = z.infer<typeof JudgeListOutput>;

export const JudgeReviewInput = z.object({
  rubric_id: z.string().min(1),
  target: z.string().min(1),
  spec_id: z.string().optional(),
  model: z.string().optional(),
});
export type JudgeReviewInput = z.infer<typeof JudgeReviewInput>;

export const JudgeReviewOutput = SensorOutput;
export type JudgeReviewOutput = z.infer<typeof JudgeReviewOutput>;
