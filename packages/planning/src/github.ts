export interface Issue {
  number: number;
  title: string;
  body: string;
  labels: string[];
}

export interface IssueComment {
  id: number;
  author: string;
  body: string;
}

export class GitHub {
  constructor(
    private token: string,
    private repository: string,
    private apiUrl = "https://api.github.com",
  ) {}

  private async call<T>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${this.apiUrl}/repos/${this.repository}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (!res.ok) throw new Error(`GitHub ${method} ${path} failed: ${res.status} ${await res.text()}`);
    return (res.status === 204 ? undefined : await res.json()) as T;
  }

  async getIssue(number: number): Promise<Issue> {
    const i = await this.call<{ number: number; title: string; body: string | null; labels: { name: string }[] }>(
      "GET",
      `/issues/${number}`,
    );
    return { number: i.number, title: i.title, body: i.body ?? "", labels: i.labels.map((l) => l.name) };
  }

  async listComments(number: number): Promise<IssueComment[]> {
    const out: IssueComment[] = [];
    for (let page = 1; page <= 10; page++) {
      const batch = await this.call<{ id: number; user: { login: string } | null; body: string | null }[]>(
        "GET",
        `/issues/${number}/comments?per_page=100&page=${page}`,
      );
      out.push(...batch.map((c) => ({ id: c.id, author: c.user?.login ?? "unknown", body: c.body ?? "" })));
      if (batch.length < 100) break;
    }
    return out;
  }

  /** Edits the comment that carries `marker`, or posts a new one. Returns its URL. */
  async upsertComment(number: number, marker: string, body: string, existing: IssueComment[]): Promise<string> {
    const prior = existing.find((c) => c.body.includes(marker));
    const res = prior
      ? await this.call<{ html_url: string }>("PATCH", `/issues/comments/${prior.id}`, { body })
      : await this.call<{ html_url: string }>("POST", `/issues/${number}/comments`, { body });
    return res.html_url;
  }

  async addLabels(number: number, labels: string[]): Promise<void> {
    await this.call("POST", `/issues/${number}/labels`, { labels });
  }
}
