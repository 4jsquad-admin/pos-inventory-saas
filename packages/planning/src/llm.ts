import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { BetaTextBlockParam } from "@anthropic-ai/sdk/resources/beta/messages/messages";
import type { z } from "zod";

export const DEFAULT_MODEL = "claude-opus-5-5";
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

export interface Usage {
  calls: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export const emptyUsage = (): Usage => ({ calls: 0, inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 });

/** Opus 5.5 list prices per million tokens. */
export function estimateCostUsd(u: Usage): number {
  return (u.inputTokens * 4 + u.outputTokens * 20 + u.cacheReadTokens * 0.2 + u.cacheWriteTokens * 5) / 1_000_000;
}

export interface Agent {
  client: Anthropic;
  model: string;
  effort: Effort;
  usage: Usage;
  /** Shared system blocks for every call in a run: role preamble plus the cached project context. */
  system: BetaTextBlockParam[];
}

/**
 * One structured call. Every call in a run shares the same system blocks, so the
 * project context is written to the prompt cache once and read by later calls.
 */
export async function ask<T extends z.ZodType>(agent: Agent, schema: T, prompt: string, label: string): Promise<z.infer<T>> {
  const response = await agent.client.beta.messages.parse({
    model: agent.model,
    max_tokens: 32000,
    betas: ["server-side-fallback-2026-07-01"],
    fallbacks: "default",
    thinking: { type: "adaptive" },
    output_config: { effort: agent.effort, format: betaZodOutputFormat(schema) },
    system: agent.system,
    messages: [{ role: "user", content: prompt }],
  });
  const u = response.usage;
  agent.usage.calls += 1;
  agent.usage.inputTokens += u.input_tokens;
  agent.usage.outputTokens += u.output_tokens;
  agent.usage.cacheReadTokens += u.cache_read_input_tokens ?? 0;
  agent.usage.cacheWriteTokens += u.cache_creation_input_tokens ?? 0;
  if (response.stop_reason === "refusal") throw new Error(`${label}: the model declined this request.`);
  if (response.stop_reason === "max_tokens") throw new Error(`${label}: ran out of output tokens.`);
  if (!response.parsed_output) throw new Error(`${label}: returned no valid result.`);
  return response.parsed_output;
}
