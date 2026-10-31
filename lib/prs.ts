const REPO = process.env.GITHUB_REPO ?? "gordonkoehn/baselHack26-t3";
const WORKING_MS = 30 * 60 * 1000;

export type PR = { number: number; title: string; url: string; draft: boolean; updated: string };
type Mention = { sender: string; subject: string; excerpt: string; created_ts: string };

export async function getOpenPRs(): Promise<PR[]> {
  const res = await fetch(`https://api.github.com/repos/${REPO}/pulls?state=open&per_page=50`, {
    headers: {
      Accept: "application/vnd.github+json",
      ...(process.env.GITHUB_TOKEN && { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }),
    },
    // shortcut: unauthenticated GitHub allows 60 requests/hour per IP; set GITHUB_TOKEN if it hits the limit.
    next: { revalidate: 60 },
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
