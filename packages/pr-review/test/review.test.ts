import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { runReview } from "../src/review.js";
import type { Reviewer } from "../src/reviewers.js";

const reviewers: Reviewer[] = ["a", "b", "c"].map((id) => ({ id, name: id, focus: "- x" }));
const ctx = { pr: { title: "t", body: "", baseRef: "m", headRef: "h" }, files: [], sharedPrompt: "shared", omitted: [] };
const usage = { input_tokens: 1, output_tokens: 1 };

/** A client whose streams start only when told to, recording the calls it gets. */
function fakeClient(opts: { failFirst?: boolean } = {}) {
  const calls: { effort: string }[] = [];
  let begin = () => {};
  const client = {
    beta: {
      messages: {
        stream: (params: { output_config: { effort: string } }) => {
          const isFirst = calls.push({ effort: params.output_config.effort }) === 1;
          return {
            once: (_event: string, listener: () => void) => {
              begin = listener;
            },
            finalMessage: async () => {
              if (isFirst && opts.failFirst) throw new Error("boom");
              return { usage, stop_reason: "end_turn", parsed_output: { findings: [], notes: "" } };
            },
          };
        },
        parse: async (params: { output_config: { effort: string } }) => {
          calls.push({ effort: params.output_config.effort });
          return { usage, stop_reason: "end_turn", parsed_output: { verdict: "approve", summary: "", findings: [], dropped: 0 } };
        },
      },
    },
  };
  return { client: client as unknown as Anthropic, calls, begin: () => begin() };
}

describe("runReview", () => {
  it("uses one effort for every call, so they can share the prompt cache", async () => {
    const { client, calls } = fakeClient();
    const result = await runReview(client, ctx, { reviewers });
    expect(calls).toHaveLength(4);
    expect(new Set(calls.map((c) => c.effort)).size).toBe(1);
    expect(result.usage.calls).toBe(4);
  });

  it("still runs the other reviewers when the first one fails before it starts", async () => {
    const { client } = fakeClient({ failFirst: true });
    const result = await runReview(client, ctx, { reviewers });
    expect(result.specialists.map((s) => s.error)).toEqual(["boom", undefined, undefined]);
  });

  it("starts only the first reviewer until its response begins", async () => {
    const { client, calls, begin } = fakeClient();
    let finish = () => {};
    const gate = new Promise<void>((resolve) => (finish = resolve));
    const messages = client.beta.messages as unknown as { stream: (p: unknown) => { finalMessage: () => Promise<unknown> } };
    const original = messages.stream;
    messages.stream = (p) => {
      const s = original(p);
      const finalMessage = s.finalMessage;
      return { ...s, finalMessage: () => gate.then(finalMessage) };
    };
    const run = runReview(client, ctx, { reviewers });
    await new Promise((r) => setTimeout(r, 5));
    expect(calls).toHaveLength(1);
    begin();
    await new Promise((r) => setTimeout(r, 5));
    expect(calls).toHaveLength(3);
    finish();
    await run;
  });
});
