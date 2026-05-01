// Owner: harness-judges
// Provider abstraction for LLM-as-judge calls. SPEC §3, §7.
// MVP impl: Anthropic via @anthropic-ai/sdk. Cost via hardcoded pricing tables.

import Anthropic from '@anthropic-ai/sdk';

export interface LlmRunOptions {
  model: string;
  maxTokens: number;
  temperature: number;
  stop?: string[];
}

export interface LlmRunResult {
  text: string;
  tokensInput: number;
  tokensOutput: number;
  costUsd: number;
  latencyMs: number;
}

export interface LlmRunner {
  run(prompt: string, opts: LlmRunOptions): Promise<LlmRunResult>;
}

// Pricing table — USD per 1M tokens. Hardcoded per model.
// NOTE: numbers are placeholders pending official Sonnet 4.6 pricing.
// Source: anthropic.com/pricing (claude-sonnet-4 family; treated as approx).
interface ModelPrice {
  inputPerMTok: number;
  outputPerMTok: number;
}

const PRICING: Record<string, ModelPrice> = {
  'claude-sonnet-4-6': { inputPerMTok: 3, outputPerMTok: 15 },
  'claude-3-5-sonnet-latest': { inputPerMTok: 3, outputPerMTok: 15 },
  'claude-3-5-sonnet-20241022': { inputPerMTok: 3, outputPerMTok: 15 },
  'claude-3-opus-latest': { inputPerMTok: 15, outputPerMTok: 75 },
  'claude-3-haiku-20240307': { inputPerMTok: 0.25, outputPerMTok: 1.25 },
};

const DEFAULT_PRICE: ModelPrice = { inputPerMTok: 3, outputPerMTok: 15 };

export function priceFor(model: string): ModelPrice {
  return PRICING[model] ?? DEFAULT_PRICE;
}

export function computeCostUsd(
  model: string,
  tokensInput: number,
  tokensOutput: number,
): number {
  const p = priceFor(model);
  return (tokensInput / 1_000_000) * p.inputPerMTok + (tokensOutput / 1_000_000) * p.outputPerMTok;
}

export interface AnthropicRunnerOptions {
  apiKey?: string;
  client?: Anthropic;
}

export class AnthropicRunner implements LlmRunner {
  private readonly client: Anthropic;

  constructor(opts: AnthropicRunnerOptions = {}) {
    if (opts.client) {
      this.client = opts.client;
    } else {
      const apiKey = opts.apiKey ?? process.env['ANTHROPIC_API_KEY'];
      if (!apiKey) {
        throw new Error('ANTHROPIC_API_KEY is required to construct AnthropicRunner');
      }
      this.client = new Anthropic({ apiKey });
    }
  }

  async run(prompt: string, opts: LlmRunOptions): Promise<LlmRunResult> {
    const start = Date.now();
    const params: {
      model: string;
      max_tokens: number;
      temperature: number;
      messages: { role: 'user'; content: string }[];
      stop_sequences?: string[];
    } = {
      model: opts.model,
      max_tokens: opts.maxTokens,
      temperature: opts.temperature,
      messages: [{ role: 'user', content: prompt }],
    };
    if (opts.stop && opts.stop.length > 0) {
      params.stop_sequences = opts.stop;
    }

    const response = await this.client.messages.create(params);
    const latencyMs = Date.now() - start;

    const text = response.content
      .filter((block): block is { type: 'text'; text: string } => block.type === 'text')
      .map((block) => block.text)
      .join('');

    const tokensInput = response.usage.input_tokens;
    const tokensOutput = response.usage.output_tokens;
    const costUsd = computeCostUsd(opts.model, tokensInput, tokensOutput);

    return { text, tokensInput, tokensOutput, costUsd, latencyMs };
  }
}
