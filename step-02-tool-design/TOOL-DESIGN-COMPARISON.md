# Bad vs good: why `delete_note` gets called correctly and `note_op` doesn't

The model never reads our code. It picks a tool, and fills in its arguments, only from the **name**, the **description** and the **input schema**. After the call, it acts only on the **result** it gets back. Everything below follows from that.

- Bad version: `note_op` in [`src/bad-tool-example.ts`](src/bad-tool-example.ts). It is not registered on the server.
- Good version: `delete_note` in [`src/index.ts`](src/index.ts).

| | Bad: `note_op` | Good: `delete_note` | Why it matters |
|---|---|---|---|
| **Name** | `note_op` | `delete_note` | Clients such as claude.ai search tool names for the user's words. "Delete my note" matches `delete_note`; it matches nothing in `note_op`. |
| **Title and description** | None | "Permanently delete one account note by its ID. This can't be undone. To find a note's ID, use list_notes." | With no description the model guesses. The good one says what it does, that it's permanent, and which sibling tool to use first. |
| **Input schema** | `x`: any string; `mode`: any string | `id`: must match `n_` plus 17 characters, with a description and an example | A loose schema lets the model send a title, "all" or nothing useful. The tight one refuses a wrong value before the handler runs, with a message saying how to fix it. |
| **One job per tool** | `mode: "all"` secretly deletes every note | Deletes exactly one note | Hidden modes are the most dangerous design here: one wrong argument wipes all data. |
| **Annotations** | None | `destructiveHint: true`, `readOnlyHint: false`, `idempotentHint: true` | The host uses `destructiveHint` to ask the user before running it. With no annotations the host has to guess. |
| **Errors** | Throws `ERR_404` | `isError: true` and "No note has the ID …, so nothing was deleted. It may already be gone. Use list_notes to check the current note IDs." | A thrown code gives the model nothing to act on (it may tell the user "the server is down"). A clear error gives it the next step. |
| **Result** | `"ok"` | "Deleted note n_…" plus `structuredContent: { deletedId }` | "ok" doesn't say what happened. The good result names the note, and code can read the structured part. |

## What would go wrong with the bad version

1. **It isn't picked.** A user says "delete the note about Karachi Foods". Nothing in `note_op` matches, so the model may say it can't delete notes.
2. **It's called with the wrong argument.** If it is picked, the model may pass the title "Karachi Foods" as `x`, because nothing says `x` is an ID. The tool throws, and the model tells the user something is broken.
3. **It deletes everything.** The model guesses `mode: "all"` to "make sure", and with no `destructiveHint` the host may not ask first.

## The rule I'm taking away

The name, the description and the schema are a prompt written for the model. Write them the way a user talks, keep each tool to one job, make wrong input impossible or clearly refused, and make every result and error say what happened and what to do next.
