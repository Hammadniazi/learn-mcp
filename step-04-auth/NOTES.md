# Step 04 notes: sign-in with Better Auth and D1

Live MCP URL: https://learn-mcp-step-04.hammad-mcp.workers.dev/mcp

Defence video: _(add your link here)_

*Draft written by Claude at my request. I checked it and will rewrite any part I can't explain myself.*

## What this step adds

The step 03 notes server, now behind OAuth sign-in:

- **Better Auth as the sign-in server, in the same Worker** (`src/auth-config.ts`, `src/auth.ts`). Email and password sign-in, with `mcp()` from `@better-auth/mcp` as the OAuth server, `cimd()` from `@better-auth/cimd` for Client ID Metadata Documents, `jwt()` for signed tokens, and the `organization()` plugin for companies and roles. Dynamic Client Registration is off.
- **D1 for sign-in data only** (`learn-mcp-step-04-auth`): users, sessions, connected apps, consents, companies, members and rate-limit counters. Schema from `npx auth generate --config auth.cli.ts` in `migrations/0001_better_auth.sql` and `0002_rate_limit.sql`.
- **A personal company on first sign-up**, with the new user as its `admin`.
- **`/mcp` behind the token** (`requireMcpAuth` in `src/index.ts`, `src/identity.ts`). No token or a bad one gets 401 with a `WWW-Authenticate` header pointing to `/.well-known/oauth-protected-resource/mcp`. The user comes from the token's `sub`, the company from a claim the server sets at consent (`urn:learn-mcp:org_id`), and the role from the `member` table on every request. A removed user gets 403 on their next call.
- **Per-user notes.** KV keys are `org:<orgId>:user:<userId>:note:<noteId>`, built from the verified caller, never from tool arguments.
- **An admin-only tool, `list_company_members`.** Everyone can see it, and the handler checks the role on every call. Members get a "Permission denied (403)" error and no names.
- **Our own login and consent pages** (`src/pages.ts`), and **our own CIMD fetcher for Workers** (`src/cimd-fetch.ts`), because Better Auth's ready-made fetcher only runs on Node.

## How a connection works (what happened when I clicked Connect)

1. Claude calls `/mcp` with no token and gets a 401 that points to the protected-resource metadata.
2. It reads that, finds the sign-in server at `/api/auth`, and reads its metadata.
3. Claude's client ID is a URL to a file describing Claude. Our server fetches and checks it.
4. I sign in on `/login` and approve on `/consent`. The server picks my company here.
5. Claude swaps the one-time code (with PKCE) for an access token that is made for this server only, and expires.
6. Every call sends the token. The server checks it, then looks up my role in D1.

## Testing (13 December 2026)

- **Automated:** 55 tests pass (`npm test`), in the Workers runtime with a local D1 and KV. They cover the 401 and 403 rules (no token, junk token, wrong audience, wrong issuer, expired, no company, removed member), one user unable to read, list, delete or attach another user's note, the admin-only tool (member refused, demoted admin refused on the next call, admins see only their own company), the CIMD fetcher's redirect rules, CORS, and the 429 after repeated wrong passwords. The tests mint tokens with the server's own keys, so they skip the browser part of sign-in; that part was tested by hand below.
- **Claude (claude.ai):** connected, signed up on our login page, approved consent, saved a note, listed it, and listed company members as admin. Screenshot: `claude.png`.
- **ChatGPT:** connected and listed the same note. It skipped the login page because my browser was still signed in from Claude, so it connected as the same user. In a private window, a second account saw no notes. The live database then had 2 users in 2 companies. Screenshot: `chatgpt.png`.
- **Local limit:** locally, ChatGPT's client document answers 403 (a bot check), so ChatGPT can only be tested against the deployed server, as the README warns.

## Security review (README prompt 8)

Checked on the live server:

- A sign-in that asks to send the code to a different redirect URI is refused (`invalid_redirect`), one without PKCE is refused, and one for another server's resource is refused (`invalid_target`).
- Dynamic Client Registration answers 403.
- A sign-in posted from another website is refused ("Invalid origin"). The login and consent pages can't be framed by other sites (CSP `frame-ancestors 'none'`).
- `.dev.vars` is git-ignored. The live Worker has its own `BETTER_AUTH_SECRET`, different from the local one.
- The CIMD fetcher hands back 301, 302, 303, 307 and 308 without following them (Better Auth then refuses the client), lets 304 through, and refuses http, internal addresses and slow servers.

Fixed:

1. A browser's CORS preflight on `/mcp` got 401, because a preflight never carries a token. It's now answered without one; real requests still need a token, and requests from unknown websites get 403.
2. Better Auth only turns rate limiting on when it detects production, which it can't on Workers. It's now on, with counters in D1 and the client IP from `cf-connecting-ip`. Live: three wrong passwords, then 429.

Left for later: emails aren't verified at sign-up. Harmless while everyone gets their own company, but it matters once invitations arrive (step 7).

## Things that surprised me

- `.dev.vars` can't override a normal text setting in `cf`, so `BETTER_AUTH_URL` depends on the build mode in `cloudflare.config.ts`.
- A new Worker with a required secret can't be deployed until the secret exists, and a secret can't be set on a Worker that doesn't exist, so the first deploy used `--secrets-file .dev.vars`, and then I set a new production secret with `cf workers secrets update ... --type secret_text`.
- On a first sign-up, the session is created before the company, so the server finds the company in the membership table at consent.

## Practice questions

Practice: 1 B, 2 C, 3 D, 4 D, 5 A, 6 B, 7 A, 8 B, 9 D, 10 B, 11 B, 12 D, 13 C, 14 B, 15 A

Marked: 9 of 15. Missed 4 (A), 5 (B), 6 (C), 8 (D), 9 (C), 10 (A). (For 14 I first gave two answers, A and C, then chose B.)

## Reflection

- **What I learned:** how the 401 makes the login and token pop up when a tool is first called, why the company comes from the token and never from a tool argument, and why the role is checked on every call.
- **What was hard and how I got past it:** my first deploy failed because the secret didn't exist yet. I got past it by deploying once with `--secrets-file .dev.vars`, then setting a new production secret myself with `cf workers secrets update`.
- **What I will learn next on my own:** the practice questions I got wrong (4, 5, 6, 8, 9 and 10), and how SSO works.
