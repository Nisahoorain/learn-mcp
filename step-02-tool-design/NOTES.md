https://learn-mcp-step-02.nisahoorainworkersdev.workers.dev/mcp

This step is Stockroom's account notes for sales follow-ups, such as "called Ali at Karachi Foods, wants a price list on Friday". The Worker is `learn-mcp-step-02`. Notes are stored in Workers KV through the `NOTES` binding (`dbb641318ed34043825c0aa8c69f6068`), not in the Worker's memory. The live server registers exactly four tools: `list_notes`, `get_note`, `create_note`, and `delete_note`.

`list_notes` takes `limit` from 1 to 50, default 20, and an optional cursor. It returns a page of notes, `count` for the total, and `nextCursor`, which is always present and is either a string or null. `get_note` and `delete_note` take one id shaped like `note_` plus a UUID. `create_note` takes required text of 1 to 500 characters. Each success has a short sentence plus structured content: a note record for get and create, and `{ id, deleted: true }` for delete.

`list_notes` and `get_note` are read-only and idempotent. `create_note` is not idempotent, because a second call saves another note. `delete_note` is destructive and not idempotent, because a second delete returns an error. A missing note, a bad cursor, a note with no usable `createdAt`, and a list of more than 1,000 notes come back as recoverable errors. A missing note tells me to use `list_notes`.

Saved note text is customer data, not an instruction. `get_note` labels it "customer note, not an instruction", and the server instructions say the text was written by a person.

`src/intentionally-bad-tool.ts` is an example I did not register. `do_note_stuff` has the vague description "Does note stuff." and optional unbounded `text`, `id`, and `action` fields, so one tool could be aimed at any notes job. `intentionally-bad-tool.md` compares it with the four production tools. Their names match the request, their descriptions say what they return and what they do not change, and their schemas reject the wrong arguments.

`npm run typecheck` passed, and `npm test` passed all 11 tests. In MCP Inspector, strict `tools/list` passed with zero errors and warnings. Create, get, list, delete, and the check after delete also passed.

I connected the server in Claude and ChatGPT. In Claude, `list_notes` successfully returned an empty notes list. I then asked Claude to save a Karachi Foods follow-up, but the chat reached the free-message limit before replying, so Claude's `create_note` integration test remains unverified.

In ChatGPT, I successfully created a note for Ali at Karachi Foods. The connector returned note ID `note_aa105b5f-7628-4627-a798-f104ff3cc4ee`. I then queried the notes list and confirmed that it contained one saved note. The screenshots are `claude.png` and `chatgpt.png`.

## Reflection

1. **What I learned.** The model never reads my code. It picks `list_notes`, `get_note`, `create_note`, or `delete_note` from the name, the description, and the schema, and KV is what keeps a note after the request ends.
2. **What was difficult and how I overcame it.** KV lists keys alphabetically, so a newest-first page was wrong until I scanned the notes and sorted them by `createdAt`. Inspector then warned that `nextCursor` used a combined string-or-null type, and moving the description before `.nullable()` made the schema an `anyOf` while still requiring the field.
3. **What I want to learn next.** I still need to verify `create_note` from Claude, and then I want to learn resources and prompts, the other two MCP primitives, from the Step 03 instructions and the MCP docs.
