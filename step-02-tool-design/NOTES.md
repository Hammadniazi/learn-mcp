Live MCP URL: https://learn-mcp-step-02.hammad-mcp.workers.dev/mcp

# Step 02 notes: Designing good tools

## What I built

- Four notes tools stored in Workers KV (binding `NOTES`, namespace `learn-mcp-step-02-notes`): `list_notes`, `get_note`, `create_note`, `delete_note`.
- Tight Zod schemas, output schemas with `structuredContent` plus a text summary, annotations (`delete_note` is `destructiveHint: true`), and errors that say what to do next.
- A deliberately bad tool for comparison: `src/bad-tool-example.ts` (not registered) and `TOOL-DESIGN-COMPARISON.md`.
- Still on Wrangler for this step (not `cf` yet).

## What I saw when testing

- **MCP Inspector (local):** create_note saved "Call with Ali at Karachi Foods" and returned an ID plus structured output. get_note with that ID showed the full note. get_note with the ID `abc` was refused by the schema, with a message saying what an ID looks like and to use list_notes.
- **Claude, only my connector on:** Saving notes used create_note, "What notes do I have" used list_notes, and "Delete the Lahore Mart note" used delete_note. In a new chat, "What exactly did Ali want?" used my connector and answered from the note.
- **Claude, with Gmail on:** Claude searched Gmail first for "Ali". After I rewrote the descriptions, it still tried Gmail first, then found my note on the second ask. Names and descriptions are search keys, but a vague question can match another connector better.
- **Delete without asking:** Claude deleted the note without asking. destructiveHint is only a hint and the host decides. My chat was on Auto. I can set delete_note to need approval in the connector settings.
- **ChatGPT:** "Show me my customer call notes" found the note and called it "your connected customer call notes system", words from my descriptions. It read "by Friday" as 12 December, a guess, because the note has no due date field.
- **What I changed after testing:** I rewrote list_notes, get_note and create_note to start with users' words ("notes from customer calls and visits: who they spoke to and what was asked for") and redeployed, so the tools match how people ask.

## Practice questions

Practice: 1 B, 2 B, 3 D, 4 B, 5 A, 6 D, 7 D, 8 A, 9 C, 10 D, 11 A, 12 C, 13 D, 14 C, 15 B
Score: 11/15. Missed 2 (A), 3 (C), 4 (D) and 6 (B).

## Reflection

- **What I learned:** The tool description decides whether a tool gets picked.
- **What was hard, and how I got past it:** In my first test, Claude didn't pick the tool we designed and called the Gmail connector instead. I made the description clearer, and then it worked.
- **What I will learn next on my own:** Stateless servers, and how hosts use annotations.
