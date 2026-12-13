# Step 03 notes: resources and prompts

Live MCP URL: https://learn-mcp-step-03.hammad-mcp.workers.dev/mcp

## What this step adds

The step 02 notes server, plus:

- **A resource template, `note://{id}`.** `resources/list` shows the newest 50 notes. `resources/read` returns one note's text, labelled as user-written data.
- **A list-changed notification.** `create_note` and `delete_note` call `notify.resourcesChanged()`. It reaches only clients holding a `subscriptions/listen` stream open on the same copy of the Worker, because the handler keeps its listeners in memory. I watched it arrive locally with two curl commands.
- **One prompt, `summarize_notes`**, with an optional `tag` (an account name or word to focus on, because notes have no tags field).
- **A move from Wrangler to the Cloudflare CLI (`cf`)**: `cloudflare.config.ts`, Cloudflare's Vite plugin, and `cf dev` on http://localhost:5173/mcp.

## Why MCP prompts are rarely used today, and how skills differ

*Draft written by Claude at my request (README prompt 4). I checked it and will rewrite any part I can't explain myself.*

A prompt is a message template that the **user** picks from a menu in the client. The server only builds the message, and the model then does the work.

They are rarely used for three reasons:

- **The user has to know the prompt exists and pick it.** If they just ask "what did Karachi Foods want this week?", the prompt is never used, even though it fits.
- **Clients show prompts differently, and some don't show them at all.** A procedure that only works when the client has a prompt menu doesn't travel well.
- **It is loaded only at the moment it is picked**, as one message, so it can't guide the model later in the same conversation.

A **skill served over MCP** (step 10) is a set of instructions that the server publishes as a `skill://` resource:

| | Prompt | Skill over MCP |
| --- | --- | --- |
| Who picks it | The user, from a menu | The model, when the task needs it |
| When it loads | When the user picks it | When the model decides it needs it, then it stays available |
| Across clients | Depends on each client's prompt menu | Read through the standard resources calls, so it works wherever resources and the skills extension work |

So for "how to summarize notes well", a skill is the better long-term home. The prompt here is kept small, to learn the primitive.

## Tool, resource or prompt? (README prompt 5)

*Draft written by Claude at my request. I checked each row against the code.*

The test I used for each feature is "who should decide to use it?". The model decides on tools, the app or the user decides on resources, and the user picks prompts.

| Feature | Primitive | Why |
| --- | --- | --- |
| `list_notes` | Tool | The model needs it mid-answer, with arguments it chooses (`limit`, `cursor`). Read-only, so it's marked `readOnlyHint`. |
| `get_note` | Tool | The model decides which note to read while it works (for example from inside `summarize_notes`). Clients that don't show resources still reach every note this way. |
| `create_note` | Tool | It changes data. A resource must never change anything, and only tools carry annotations the host can act on. |
| `delete_note` | Tool | It removes data permanently, so it's marked `destructiveHint` for the host to confirm with the user. |
| `note://{id}` | Resource (template) | A rep picks a note to attach on purpose ("look at this one"). It's fixed data at an address, and reading it changes nothing. |
| `summarize_notes` | Prompt | A manager starts the same task again and again from a menu, with one argument. The server only builds the message; the model does the work with the tools. |

**Same data, three ways.** One note can be reached as a tool result (`get_note`), as an attached resource (`note://…`), or used inside a prompt's task. That's on purpose: clients differ in which primitives they show, so the tools keep the server working everywhere.

**Anything that should move?**

- **Nothing has to move now.** Each feature matches who controls it.
- **Later, `summarize_notes` belongs in a skill** (step 10), so the model can use the procedure whenever someone asks for a summary, without anyone picking it from a menu.
- **I kept search out of resources on purpose.** If we add "find notes that mention Karachi", it should be a tool, because the model has to pass the search word at the moment it decides to search. A `note://search/{word}` resource would stretch templates into a query language.
- **Watch for a hidden write.** If someone later wants "mark a note as read when it's opened", that must be a tool, never part of `resources/read`.

## How each client shows resources and prompts (tested 12 to 13 December 2026)

| Client | Prompt (`summarize_notes`) | Resources (`note://{id}`) |
| --- | --- | --- |
| claude.ai (web) | Shown. Picked from the **+** menu, it is attached to the message as a `summarize_notes_text` chip, and Claude follows it with the notes tools. | Not shown. The **+** menu only has an on/off switch for the connector, with no way to pick a note to attach. |
| Claude Desktop | Not checked yet. | Not shown. Same as the web: only the on/off switch. |
| MCP Inspector (v2.19) | Shown in the **Prompts** tab. With tag `Karachi Foods`, it returned the message with the tag filled in. | Shown in the **Resources** tab: the listed notes and the `note://{id}` template, and clicking a note previews its text. |
| ChatGPT (Free plan) | Not shown. Neither the **+** menu nor typing **/** offers `summarize_notes`. | Not shown. From **+** I can pick the whole "Step 03 notes" app (it shows as a chip on the message), but not one note. The model then reads the notes with the tools. |

**What this means:** the server does offer resources (the Inspector and a live `resources/list` call both show them), but neither Claude nor ChatGPT lets a user attach them yet, and ChatGPT doesn't show the prompt either. When I asked Claude "what does this note say?", the **model** fetched the note with the tools instead. This is why the tools stay: they reach the same notes in every client.

**Two things I noticed while testing:** with my step 02 connector also switched on, Claude summarized notes from both servers together, so I switch other connectors off when testing one step. Claude also spotted that I had saved the same call twice.

## Practice questions

Practice: 1 D, 2 A, 3 D, 4 C, 5 A, 6 A, 7 A, 8 C, 9 D, 10 C, 11 C, 12 B, 13 B, 14 C, 15 A

Marked: 9 of 15. Missed 3 (B), 5 (D), 7 (B), 10 (B), 13 (A), 14 (D).

## Reflection

- **What I learned:** tools, resources and prompts, and how and who controls each of them.
- **What was hard and how I got past it:** the Inspector tabs hiding until you connect, the local vs live server mix-up, and Claude and ChatGPT not showing resources.
- **What I will learn next on my own:** what I missed, and the practice questions I got wrong.
