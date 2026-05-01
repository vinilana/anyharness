// Owner: harness-architect — frontmatter of .harness/judges/<rubric>.md. SPEC §7, §15.
import { z } from 'zod';
import { Regulation } from './common.js';

export const RubricInputKind = z.enum(['target', 'spec-ref', 'diff-stats']);

export const JudgeRubricFrontmatter = z.object({
  id: z.string().min(1).regex(/^[a-z0-9][a-z0-9._-]*$/i),
  regulation: Regulation,
  model: z.string().default('claude-sonnet-4-6'),
  description: z.string(),
  inputs: z.array(z.object({
    kind: RubricInputKind,
    optional: z.boolean().default(false),
  })).default([]),
  budget: z.object({
    maxTokensInput: z.number().int().positive().default(30000),
    maxTokensOutput: z.number().int().positive().default(2000),
    maxLatencySeconds: z.number().int().positive().default(60),
  }).optional(),
});
export type JudgeRubricFrontmatter = z.infer<typeof JudgeRubricFrontmatter>;
