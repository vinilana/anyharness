// Owner: harness-judges
// MCP tool handlers for judge.list and judge.review. SPEC §4, §9.

import type {
  JudgeListInput,
  JudgeListOutput,
  JudgeReviewInput,
  JudgeReviewOutput,
} from '../shared/schemas/tools/judges.js';
import type { HarnessPaths } from '../storage/paths.js';
import { loadRubrics } from './rubric-loader.js';
import { reviewWithJudge } from './runner.js';
import type { LlmRunner } from './llm-runner.js';

export async function handleJudgeList(
  paths: HarnessPaths,
  input: JudgeListInput,
): Promise<JudgeListOutput> {
  const all = await loadRubrics(paths);
  const items: JudgeListOutput['rubrics'] = [];
  for (const [id, rubric] of all) {
    if (input.rubric && input.rubric !== id) continue;
    items.push({
      rubric_id: id,
      regulation: rubric.frontmatter.regulation,
      model: rubric.frontmatter.model,
      description: rubric.frontmatter.description,
    });
  }
  items.sort((a, b) => a.rubric_id.localeCompare(b.rubric_id));
  return { rubrics: items };
}

export async function handleJudgeReview(
  paths: HarnessPaths,
  runner: LlmRunner,
  input: JudgeReviewInput,
): Promise<JudgeReviewOutput> {
  return reviewWithJudge(paths, runner, input);
}
