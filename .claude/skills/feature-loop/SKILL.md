---
name: feature-loop
description: Build a new feature end to end in one go - analyse, code, test, review, commit, deploy a preview, then go live after one confirmation. Use when the user asks for /feature-loop, the "whole loop" or "full loop", or wants a new feature built and shipped ("neues Feature", "bau mir ... und deploy das"). Not for questions, small one-line fixes, or code the user only wants written without shipping.
---

# Feature loop

Argument: what to build. If there is none, ask for it in one sentence.

Run all phases without pausing, except at the stops named below. Keep the task list current, one item per phase. Talk to the user in their language.

## What invoking this authorizes

- **Allowed without asking:** create a feature branch, edit files, run tests and builds, start a local dev server, run reviews, commit to the feature branch, deploy a **preview**.
- **Needs the one confirmation in phase 7:** merge to `master`, push, deploy to production.
- **Always ask first, whenever it comes up:** deleting or migrating real data, schema changes, changing production environment variables or secrets, new paid services, new dependencies the feature could do without.
- **Never:** force-push, `--no-verify`, or deleting, skipping or weakening a test or check to get green.

## 1. Prepare

1. Read the project's own instructions (`CLAUDE.md`, `AGENTS.md`, README) and follow any coordination rules in them, such as Agent Mail or file reservations. They win over this skill.
2. Check `git status`. If there are uncommitted changes that are not yours, stop and ask what to do with them. The untracked `.claude/` folder can stay as it is.
3. On `master`: `git switch -c feature/<short-slug>`.
4. Run `npm test` once before touching anything. If it already fails, tell the user and ask; do not build on red.

## 2. Analyse

Read the code the feature touches. List every place the change must reach: callers, tests, fixtures, config, exports. Write down 3 to 5 acceptance criteria someone could check by hand; later phases test against them.

Stop and ask only if the request can be read in ways that lead to different builds, or if a decision is hard to reverse. Otherwise pick the obvious reading, say which one in a line, and go on.

## 3. Code

Make the smallest complete change, in the style of the surrounding code. New non-trivial logic gets a test that fails when the logic breaks.

## 4. Test

1. Run `npx --no-install tsc --noEmit`, `npm test` and `npm run build`. Tests live in `lib/*.test.ts`.
2. If the change is visible in the app: start the dev server with `preview_start` and the name `hq` (port 3100); `?demo` plays a meeting, a boat arrival and a farewell. Reading the board needs a sign-in, so `.env.local` needs `HQ_PASSWORD`, `AGENT_MAIL_TOKEN`, `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Check each acceptance criterion in the browser, read the console and network errors, and take a screenshot as proof. Never ask the user to check this for you.
3. On failure: find the root cause, fix it, rerun. After **3 rounds** without green, stop and report what fails and what you tried.

## 5. Review

Send the diff to fresh subagents in parallel, all read-only. Give them the diff range and the acceptance criteria, not your opinion of the code.

| Agent | When |
|---|---|
| `code-reviewer` | always |
| `typescript-reviewer` | `.ts`, `.tsx`, `.js`, `.jsx` changed |
| `react-reviewer` | `.tsx` or `.jsx` changed |
| `security-reviewer` | user input, auth, API routes, secrets or external calls changed |

If one of these agents does not exist here, use `general-purpose` with the same brief.

Check each finding against the code before acting; reviewers can be wrong. Fix confirmed CRITICAL and HIGH findings and any MEDIUM that is a real bug. List the rest in the final report without fixing them. After fixes go back to phase 4. After **2 review rounds** with CRITICAL or HIGH findings still open, stop and report them.

## 6. Commit and preview

1. Stage specific files, never `git add -A`. Check the diff for secrets and debug leftovers. Commit in the repo's message style.
2. Deploy a preview from the clean tree: `vercel deploy --yes`, which prints the preview URL.
3. Open the preview and check the main acceptance criterion and the console.
   - If it asks for a login, do not sign in. Confirm the deployment is ready with `vercel inspect <url>` and report that the page itself was not checked.
   - If it fails because preview environment variables are missing, report that. Do not add them yourself.

## 7. The one stop: go live?

Tell the user in a few lines: what was built, test and review results, open MEDIUM or LOW findings, the preview link, and anything not checked. Then ask whether it should go live. End the turn and wait.

If the answer is no or a change request: make the change and return to phase 4.

## 8. Go live

Only after an explicit yes.

1. `git fetch`. If `origin/master` moved, rebase onto it and rerun phase 4 step 1.
2. Fast-forward merge into `master` and push it.
3. Deploy once, not twice. If the pushed commit gets a Vercel status (`gh api repos/{owner}/{repo}/commits/<sha>/check-runs` and `/status`), that push already deploys, so wait for it. Otherwise run `vercel deploy --prod --yes`.
4. Check production: the deployment is ready, the page loads, the main acceptance criterion works, no new console errors.
5. If production is broken: tell the user at once what is wrong and ask whether to roll back (`vercel rollback`). Do not roll back unasked.
6. Delete the merged feature branch and stop the dev server.

## 9. Report

Say in a few lines: what is live and where, what was verified and how, what was not checked, and any open findings. If the loop stopped early, say at which phase and why.
