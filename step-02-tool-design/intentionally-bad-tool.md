# Intentionally bad tool

`src/intentionally-bad-tool.ts` is a teaching example. It is not registered on the live MCP server. `src/index.ts` does not import it, and its handler does not read or write the notes KV namespace.

The bad tool is one function, `do_note_stuff`, with the description "Does note stuff." and an input object whose `text`, `id`, and `action` fields are all optional strings. Nothing limits the text length, checks the id, or says which actions exist. A call can succeed with an empty object, and the only result is the word `ok`.

That shape is a poor fit for Stockroom's notes. A rep says "show my follow-ups", "save this note", "open that note", or "delete that note". The name `do_note_stuff` does not contain those words, so a client that searches tool names can miss it, and a model that does see it can pick it for any of those jobs. The description does not say what the tool returns or what it refuses to do. The free `action` string makes one tool list, read, create, and delete, so the host cannot treat a read as safe and a delete as destructive.

## Why the production tools are called more reliably

The live server offers four tools. Each name is the action a person would ask for, each description says when to use it, and each schema rejects arguments that do not belong.

| | `do_note_stuff` | Production tools |
| --- | --- | --- |
| Name | Generic. It does not say list, get, create, or delete. | `list_notes`, `get_note`, `create_note`, and `delete_note` match the request. |
| Description | "Does note stuff." fits almost any sentence about notes. | Each description says what the tool returns and what it does not change. `get_note` points to `list_notes` when the id is unknown. `create_note` says it does not update or delete. |
| Input | Optional unbounded strings, including an open `action`. | `list_notes` takes a page size from 1 to 50 and an optional cursor. `get_note` and `delete_note` take one id shaped like `note_` plus a UUID. `create_note` takes required text of 1 to 500 characters. |
| Result | `ok`, with no id and no page. | A short sentence plus structured fields. A new note returns its id. A list returns the page, the total, and `nextCursor`. |
| Safety | One tool can be aimed at any operation, and it sets no read or delete hint. | `list_notes` and `get_note` are marked read-only. `create_note` is not idempotent, because a second call saves another note. `delete_note` is marked destructive. |

`list_notes` is the one to call for "what notes do I have?" because the name and the opening of the description say list, and the schema will not accept a note body. `get_note` is the one to call when an id is already known. `create_note` is the one to call to save a follow-up, and an empty or oversized body fails before anything is stored. `delete_note` is the one to call to remove a single note, and a missing id comes back as a recoverable error that points at `list_notes`.

Use the four production tools. Leave `do_note_stuff` unregistered.
