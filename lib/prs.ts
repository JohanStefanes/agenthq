const REPO = process.env.GITHUB_REPO ?? "gordonkoehn/baselHack26-t3";
// A PR counts as taken while some agent mentioned it within this window.
const WORKING_MS = 30 * 60 * 1000;

// ci/review/conflict are only known with GITHUB_TOKEN (GraphQL needs auth); without it they stay undefined.
export type PR = {
  number: number;
  title: string;
  url: string;
  draft: boolean;
  updated: string;
  ci?: "pass" | "fail" | "pending" | null;
  review?: "approved" | "changes" | "pending" | null;
  conflict?: boolean;
};
type Mention = { sender: string; subject: string; excerpt: string; created_ts: string };

// One GraphQL call gets every open PR with its CI, review and merge state (REST would need 2 calls per PR).
const QUERY = `query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) {
  pullRequests(states: OPEN, first: 50, orderBy: {field: UPDATED_AT, direction: DESC}) { nodes {
    number title url isDraft updatedAt mergeable reviewDecision
    commits(last: 1) { nodes { commit { statusCheckRollup { state } } } }
  } } } }`;
type Node = {
  number: number;
  title: string;
  url: string;
  isDraft: boolean;
  updatedAt: string;
  mergeable: "MERGEABLE" | "CONFLICTING" | "UNKNOWN";
  reviewDecision: "APPROVED" | "CHANGES_REQUESTED" | "REVIEW_REQUIRED" | null;
  commits: { nodes: { commit: { statusCheckRollup: { state: string } | null } }[] };
};

// GitHub's enums mapped to the few states the dock shows as chips.
export function toPR(n: Node): PR {
  const ci = n.commits.nodes[0]?.commit.statusCheckRollup?.state;
  return {
    number: n.number,
    title: n.title,
    url: n.url,
    draft: n.isDraft,
    updated: n.updatedAt,
    ci: ci === "SUCCESS" ? "pass" : ci === "FAILURE" || ci === "ERROR" ? "fail" : ci ? "pending" : null,
    review: n.reviewDecision === "APPROVED" ? "approved" : n.reviewDecision === "CHANGES_REQUESTED" ? "changes" : n.reviewDecision ? "pending" : null,
    conflict: n.mergeable === "CONFLICTING",
  };
}

// The GitHub repo of a garden. Agent Mail doesn't know it, so other gardens are listed in GARDEN_REPOS as "slug=owner/repo,slug=owner/repo".
export function repoOf(slug: string, home: boolean, list = process.env.GARDEN_REPOS ?? ""): string | null {
  if (home) return REPO;
  return list.split(",").map((pair) => pair.trim().split("=")).find(([s]) => s === slug)?.[1] ?? null;
}

// With a token: full status via GraphQL. Without: the plain list, which needs no auth for a public repo.
export async function getOpenPRs(repo: string): Promise<PR[]> {
  if (process.env.GITHUB_TOKEN) {
    const [owner, name] = repo.split("/");
    const res = await fetch("https://api.github.com/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` },
      body: JSON.stringify({ query: QUERY, variables: { owner, name } }),
      next: { revalidate: 60 },
      signal: AbortSignal.timeout(8000), // a hung GitHub must not stall the board
    });
    if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
    const body = await res.json();
    if (body.errors) throw new Error(`GitHub: ${body.errors[0].message}`);
    return body.data.repository.pullRequests.nodes.map(toPR);
  }
  const res = await fetch(`https://api.github.com/repos/${repo}/pulls?state=open&per_page=50`, {
    headers: {
      Accept: "application/vnd.github+json",
      ...(process.env.GITHUB_TOKEN && { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }),
    },
    // shortcut: unauthenticated GitHub allows 60 requests/hour per IP; set GITHUB_TOKEN if it hits the limit.
    next: { revalidate: 60 },
    signal: AbortSignal.timeout(8000), // a hung GitHub must not stall the board
  });
  if (!res.ok) throw new Error(`GitHub: HTTP ${res.status}`);
  const pulls: { number: number; title: string; html_url: string; draft: boolean; updated_at: string }[] =
    await res.json();
  return pulls.map((p) => ({ number: p.number, title: p.title, url: p.html_url, draft: p.draft, updated: p.updated_at }));
}

// Newest recent message that mentions "#<number>" tells who is working on the PR. Messages are newest first.
export function workingOn(pr: { number: number }, messages: Mention[], now = Date.now()) {
  const tag = new RegExp(`#${pr.number}(?!\\d)`);
  return messages.find(
    (m) => now - Date.parse(m.created_ts) < WORKING_MS && tag.test(`${m.subject} ${m.excerpt}`),
  );
}
