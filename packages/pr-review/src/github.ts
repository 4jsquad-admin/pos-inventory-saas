import type { ReviewPayload } from "./format.js";

export interface GitHubTarget {
  token: string;
  /** "owner/name" */
  repository: string;
  prNumber: number;
  commitSha: string;
  apiUrl?: string;
}

/**
 * Posts one pull request review. The review is always a COMMENT so the bot never
 * blocks a merge by itself; the verdict is in the body. If GitHub rejects an
 * inline comment's position, the review is posted again with every finding in the body.
 */
export async function postReview(target: GitHubTarget, payload: ReviewPayload): Promise<string> {
  const url = `${target.apiUrl ?? "https://api.github.com"}/repos/${target.repository}/pulls/${target.prNumber}/reviews`;
  const send = (body: string, comments: ReviewPayload["comments"]) =>
    fetch(url, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${target.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ commit_id: target.commitSha, event: "COMMENT", body, comments }),
    });

  let res = await send(payload.body, payload.comments);
  if (res.status === 422 && payload.comments.length) {
    const inline = payload.comments.map((c) => `#### \`${c.path}:${c.line}\`\n\n${c.body}`).join("\n\n");
    res = await send(`${payload.body}\n\n### Findings\n\n${inline}`, []);
  }
  if (!res.ok) throw new Error(`GitHub rejected the review: ${res.status} ${await res.text()}`);
  const json = (await res.json()) as { html_url?: string };
  return json.html_url ?? "";
}
