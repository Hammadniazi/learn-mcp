# Check of step-05-relational-databases before commit

Checked on 19 December 2026 with the work-checker skill. Pass and fail come from the code's report, [`step-check.md`](step-check.md) (no AI in it, saved unedited). The leads in part 2 are Claude's reading: check each quote yourself before you act on it.

**Where it ran:** the project thread, with `--run` and `--live`.

## 1. What the code found

7 exceptions. All seven look like false alarms:

- [ ] **"looks like a Postgres connection string with a password" and "looks like a secret assigned in code or config"** (4 times, in `.dev.vars` and `.dev.vars.step-05`). These are the two local secret files, where secrets belong. Git ignores both: `.dev.vars` and `.dev.vars.*` (`.gitignore`, lines 12 and 13), and the git history has no commit of either file.
- [ ] **"cloudflare.config.ts still sets nodejs_compat"**. Likely because the checker matches the word in a comment. Quote: "so no nodejs_compat flag is needed." (`cloudflare.config.ts`, line 9). The flag itself isn't set.
- [ ] **"it answered HTTP 403, not 401"** and **"no `resource_metadata="…"` in the WWW-Authenticate header"**. Likely because Cloudflare blocks the checker's own program name before the request reaches the server: the same call sent as `Python-urllib/3.12` gets `error code: 1010`. Sent as `curl/8` and as `Claude-User`, it gets 401 with `WWW-Authenticate: Bearer resource_metadata="https://learn-mcp-step-05.hammad-mcp.workers.dev/.well-known/oauth-protected-resource/mcp"`.

## 2. Claude's review: leads to check yourself

- [ ] **Fork synced.** Evidence missing: the bootcamp repo has 3 newer commits. They change `AGENTS.md`, `RANKING.md` and `SUBMITTING.md`, and no step 05 file.
- [ ] **Code in the step folder and pushed.** Evidence found up to the last commit. `NOTES.md` and the two check reports are not committed yet.
- [ ] **No secrets committed.** Evidence found: only `.dev.vars.example` is tracked, with "replace-with-a-long-random-string".
- [ ] **Deployed, and `/mcp` works.** Evidence found: 401 with the metadata address without a token, and 401 for a made-up token.
- [ ] **Migrations run on a fresh Neon branch.** Evidence found on 19 December, in this thread: 0001 to 0004 were applied to the empty `step-05` branch. The files don't show it.
- [ ] **Walkthrough and ER diagram.** Evidence found: "### 1NF", "### 2NF", "### 3NF" and "## ER diagram" in `NOTES.md`.
- [ ] **Works in Claude and ChatGPT, with screenshots.** Evidence found: `claude.png`, `claude-2.png`, `claude-3.png`, `chatgpt.png` and `chatgpt-2.png` show the schema and business questions.
- [ ] **NOTES.md starts with the live URL.** Evidence found (line 3).
- [ ] **Reflection.** Evidence found: three lines, from your own answers, with the English corrected by Claude at your request.
- [ ] **Tag and form.** Not done yet.

Other leads:

- [ ] **The walkthrough isn't in your own words.** Quote: "The walkthrough and diagram were drafted by Claude at my request." (`NOTES.md`, line 7). Check: can you explain each normal form without reading it?
- [ ] **Company isolation depends on every query remembering its filter.** Quote: "WHERE o.org_id = $1" (`src/questions.ts`, line 25). The tests act as a second company, for example "gives Bob exactly his own sale" (`test/sales-tools.test.ts`, line 88). Row-level security, which makes the database enforce this, comes in step 06.

## 3. Not checked

- The tools behind sign-in on the live server: the checker never signs in. The screenshots are the evidence.
- The values of the deployed secrets.

## 4. Your decisions

- [ ] Whether to rewrite part of the walkthrough in your own words (`NOTES.md`).
- [ ] When to sync the fork, tag `step-05-done` and update the form.
