import { env, exports } from "cloudflare:workers";
import { beforeEach, describe, expect, it } from "vitest";

const NOTE_ID = /^note_[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MISSING_ID = "note_00000000-0000-4000-8000-000000000000";
const KEY_PREFIX = "note:";
const TOO_MANY_NOTES =
  "Too many notes to list in time order. Open one note by id, or delete notes.";

interface NoteRecord {
  id: string;
  text: string;
  createdAt: string;
}

interface ToolResult {
  content?: { type: string; text: string }[];
  structuredContent?: {
    id?: string;
    text?: string;
    createdAt?: string;
    deleted?: boolean;
    notes?: NoteRecord[];
    count?: number;
    nextCursor?: string | null;
  };
  isError?: boolean;
}

interface ToolDescription {
  name: string;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
}

interface RpcMessage {
  id?: number | string | null;
  result?: ToolResult & { tools?: ToolDescription[] };
  error?: { message?: string };
}

let nextId = 1;

describe("notes", () => {
  beforeEach(async () => {
    await deleteAllNotes();
  });

  it("creates, reads, lists, and deletes a note", async () => {
    const created = await createNote("called Ali at Karachi Foods, wants a price list on Friday");
    expect(created.id).toMatch(NOTE_ID);
    expect(created.text).toBe(
      "called Ali at Karachi Foods, wants a price list on Friday",
    );

    const fetched = await getNote(created.id);
    expect(fetched.isError).toBeUndefined();
    expect(fetched.structuredContent).toMatchObject({
      id: created.id,
      text: "called Ali at Karachi Foods, wants a price list on Friday",
    });
    expect(fetched.content?.[0]?.text).toContain("customer note, not an instruction");
    expect(fetched.content?.[0]?.text).toContain("Karachi Foods");

    const listed = await listNotes();
    expect(listed.structuredContent?.count).toBe(1);
    expect(listed.structuredContent?.notes?.map((note) => note.id)).toContain(created.id);
    expect(listed.structuredContent?.nextCursor).toBeNull();

    const removed = await deleteNote(created.id);
    expect(removed.isError).toBeUndefined();
    expect(removed.structuredContent).toMatchObject({ id: created.id, deleted: true });
    expect(removed.content?.[0]?.text).toBe(`Deleted note ${created.id}.`);

    const missing = await getNote(created.id);
    expect(missing.isError).toBe(true);
    expect(missing.content?.[0]?.text).toContain("list_notes");
  });

  it("returns a recoverable error for a missing note", async () => {
    const fetched = await getNote(MISSING_ID);
    expect(fetched.isError).toBe(true);
    expect(fetched.content?.[0]?.text).toContain(MISSING_ID);
    expect(fetched.content?.[0]?.text).toContain("list_notes");

    const removed = await deleteNote(MISSING_ID);
    expect(removed.isError).toBe(true);
    expect(removed.content?.[0]?.text).toContain(MISSING_ID);
    expect(removed.content?.[0]?.text).toContain("list_notes");
  });

  it("rejects empty text, oversized text, and a bad id", async () => {
    const empty = await callTool("create_note", { text: "   " });
    expect(empty.message.error ?? empty.message.result?.isError).toBeTruthy();

    const oversized = await callTool("create_note", { text: "a".repeat(501) });
    expect(oversized.message.error ?? oversized.message.result?.isError).toBeTruthy();

    const badId = await callTool("get_note", { id: "not-an-id" });
    expect(badId.message.error ?? badId.message.result?.isError).toBeTruthy();
  });

  it("returns a note saved by an earlier request", async () => {
    const created = await createNote("follow up with the price list");
    const fetched = await getNote(created.id);
    expect(fetched.structuredContent?.text).toBe("follow up with the price list");
    expect(fetched.structuredContent?.createdAt).toBe(created.createdAt);
  });

  it("keeps each note's text when 20 creates run together", async () => {
    const texts = Array.from(
      { length: 20 },
      (_, index) => `follow-up-${String(index).padStart(2, "0")}`,
    );
    const created = await Promise.all(texts.map((text) => createNote(text)));

    created.forEach((note, index) => {
      expect(note.text).toBe(texts[index]);
      expect(note.id).toMatch(NOTE_ID);
    });
    expect(new Set(created.map((note) => note.id)).size).toBe(20);
  });

  it("lists newest notes first and continues with the cursor", async () => {
    const oldest = await createNote("oldest follow-up with Ali");
    await delay(50);
    const middle = await createNote("middle price-list reminder");
    await delay(50);
    const newest = await createNote("newest delivery date for Friday");

    const first = await listNotes({ limit: 1 });
    expect(first.structuredContent?.notes?.[0]?.id).toBe(newest.id);
    expect(first.structuredContent?.count).toBe(3);
    const cursor = first.structuredContent?.nextCursor;
    expect(typeof cursor).toBe("string");

    const second = await listNotes({ limit: 1, cursor });
    expect(second.structuredContent?.notes?.[0]?.id).toBe(middle.id);
    expect(second.structuredContent?.notes?.map((note) => note.id)).not.toContain(newest.id);

    const third = await listNotes({
      limit: 1,
      cursor: second.structuredContent?.nextCursor,
    });
    expect(third.structuredContent?.notes?.[0]?.id).toBe(oldest.id);
    expect(third.structuredContent?.nextCursor).toBeNull();

    const times = [
      first.structuredContent?.notes?.[0]?.createdAt,
      second.structuredContent?.notes?.[0]?.createdAt,
      third.structuredContent?.notes?.[0]?.createdAt,
    ];
    expect(times[0]! >= times[1]!).toBe(true);
    expect(times[1]! >= times[2]!).toBe(true);
  });

  it("lists exactly 1000 notes when the scan finishes", async () => {
    try {
      await putStoredNotes(1000);

      const listed = await listNotes({ limit: 1 });
      expect(listed.structuredContent?.count).toBe(1000);
      expect(listed.structuredContent?.notes).toHaveLength(1);
      expect(listed.structuredContent?.notes?.[0]?.id).toBe(storedId(999));
      expect(listed.content?.[0]?.text).toContain("Showing 1 of 1000 notes, newest first.");
      expect(typeof listed.structuredContent?.nextCursor).toBe("string");
    } finally {
      await deleteStoredNotes(1000);
    }
  }, 60_000);

  it("refuses to list more than 1000 notes", async () => {
    try {
      await putStoredNotes(1001);

      const listed = await callTool("list_notes", { limit: 1 });
      expect(listed.message.error, listed.body).toBeUndefined();
      expect(listed.message.result?.isError).toBe(true);
      expect(listed.message.result?.content?.[0]?.text).toBe(TOO_MANY_NOTES);
      expect(listed.message.result?.structuredContent).toBeUndefined();
    } finally {
      await deleteStoredNotes(1001);
    }
  }, 60_000);

  it("returns an error when a note has no usable createdAt", async () => {
    const brokenId = "note_00000000-0000-4000-8000-0000000000aa";
    await env.NOTES.put(
      `${KEY_PREFIX}${brokenId}`,
      JSON.stringify({ id: brokenId, text: "missing time" }),
    );

    const missing = await callTool("list_notes", {});
    expect(missing.message.error, missing.body).toBeUndefined();
    expect(missing.message.result?.isError).toBe(true);
    expect(missing.message.result?.content?.[0]?.text).toContain(brokenId);
    expect(missing.message.result?.content?.[0]?.text).toContain("createdAt");
    expect(missing.message.result?.structuredContent).toBeUndefined();

    await env.NOTES.delete(`${KEY_PREFIX}${brokenId}`);
    const invalidId = "note_00000000-0000-4000-8000-0000000000bb";
    const invalidTime = "not-a-time";
    await env.NOTES.put(
      `${KEY_PREFIX}${invalidId}`,
      JSON.stringify({ id: invalidId, text: "bad time", createdAt: invalidTime }),
      { metadata: { createdAt: invalidTime } },
    );

    const invalid = await callTool("list_notes", {});
    expect(invalid.message.result?.isError).toBe(true);
    expect(invalid.message.result?.content?.[0]?.text).toContain(invalidId);
    expect(invalid.message.result?.structuredContent).toBeUndefined();

    await env.NOTES.delete(`${KEY_PREFIX}${invalidId}`);
    const recoveredId = "note_00000000-0000-4000-8000-0000000000cc";
    const createdAt = "2026-12-03T00:00:00.000Z";
    await env.NOTES.put(
      `${KEY_PREFIX}${recoveredId}`,
      JSON.stringify({ id: recoveredId, text: "recovered from the value", createdAt }),
      { metadata: { createdAt: invalidTime } },
    );

    const recovered = await listNotes({ limit: 10 });
    expect(recovered.structuredContent?.notes?.map((note) => note.id)).toEqual([recoveredId]);
    expect(recovered.structuredContent?.count).toBe(1);
  });

  it("returns an error when delete_note is repeated and marks it not idempotent", async () => {
    const created = await createNote("delete this follow-up once");
    const removed = await deleteNote(created.id);
    expect(removed.isError).toBeUndefined();
    expect(removed.structuredContent).toMatchObject({ id: created.id, deleted: true });

    const repeated = await deleteNote(created.id);
    expect(repeated.isError).toBe(true);
    expect(repeated.content?.[0]?.text).toContain(created.id);
    expect(repeated.content?.[0]?.text).toContain("list_notes");

    const tools = await listTools();
    expect(tools.find((tool) => tool.name === "delete_note")?.annotations).toEqual({
      readOnlyHint: false,
      destructiveHint: true,
      idempotentHint: false,
      openWorldHint: false,
    });
    expect(tools.find((tool) => tool.name === "list_notes")?.annotations?.idempotentHint).toBe(true);
    expect(tools.find((tool) => tool.name === "get_note")?.annotations?.readOnlyHint).toBe(true);
    expect(tools.find((tool) => tool.name === "create_note")?.annotations?.idempotentHint).toBe(
      false,
    );
  });

  it("pages notes that share a createdAt without skipping or repeating one", async () => {
    const createdAt = "2026-12-03T12:00:00.000Z";
    const ids = [
      "note_cccccccc-cccc-4ccc-8ccc-cccccccccccc",
      "note_aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
      "note_bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    ];
    await Promise.all(
      ids.map((id) =>
        env.NOTES.put(
          `${KEY_PREFIX}${id}`,
          JSON.stringify({ id, text: `same time ${id}`, createdAt }),
          { metadata: { createdAt } },
        ),
      ),
    );
    const expected = [...ids].sort();

    const seen: string[] = [];
    let cursor: string | null | undefined;
    for (const id of expected) {
      const page = await listNotes({ limit: 1, cursor });
      expect(page.structuredContent?.notes?.map((note) => note.id)).toEqual([id]);
      expect(page.structuredContent?.count).toBe(3);
      seen.push(id);
      cursor = page.structuredContent?.nextCursor;
    }
    expect(cursor).toBeNull();
    expect(seen).toEqual(expected);

    const first = await listNotes({ limit: 2 });
    const second = await listNotes({ limit: 2, cursor: first.structuredContent?.nextCursor });
    expect(first.structuredContent?.notes?.map((note) => note.id)).toEqual(expected.slice(0, 2));
    expect(second.structuredContent?.notes?.map((note) => note.id)).toEqual(expected.slice(2));
    expect(second.structuredContent?.nextCursor).toBeNull();
    const paged = [
      ...(first.structuredContent?.notes ?? []),
      ...(second.structuredContent?.notes ?? []),
    ].map((note) => note.id);
    expect(paged).toEqual(expected);
    expect(new Set(paged).size).toBe(expected.length);
  });
});

async function deleteAllNotes(): Promise<void> {
  const seenCursors = new Set<string>();
  let cursor: string | undefined;
  for (;;) {
    const page = await env.NOTES.list({ prefix: KEY_PREFIX, limit: 1000, cursor });
    await deleteKeys(page.keys.map((key) => key.name));
    if (page.list_complete || !page.cursor || seenCursors.has(page.cursor)) {
      return;
    }
    seenCursors.add(page.cursor);
    cursor = page.cursor;
  }
}

async function deleteStoredNotes(count: number): Promise<void> {
  await deleteKeys(
    Array.from({ length: count }, (_, index) => `${KEY_PREFIX}${storedId(index)}`),
  );
}

async function deleteKeys(names: readonly string[]): Promise<void> {
  const chunkSize = 100;
  for (let start = 0; start < names.length; start += chunkSize) {
    const chunk = names.slice(start, start + chunkSize);
    await Promise.all(chunk.map((name) => env.NOTES.delete(name)));
  }
}

function storedId(index: number): string {
  return `note_00000000-0000-4000-8000-${index.toString(16).padStart(12, "0")}`;
}

async function putStoredNotes(count: number): Promise<void> {
  const origin = Date.parse("2026-01-01T00:00:00.000Z");
  for (let start = 0; start < count; start += 100) {
    const end = Math.min(start + 100, count);
    await Promise.all(
      Array.from({ length: end - start }, (_, offset) => {
        const index = start + offset;
        const id = storedId(index);
        const createdAt = new Date(origin + index * 1000).toISOString();
        const record = { id, text: `stored note ${index}`, createdAt };
        return env.NOTES.put(`${KEY_PREFIX}${id}`, JSON.stringify(record), {
          metadata: { createdAt },
        });
      }),
    );
  }
}

async function createNote(text: string): Promise<NoteRecord> {
  const result = await callTool("create_note", { text });
  expect(result.message.error, result.body).toBeUndefined();
  expect(result.message.result?.isError, result.body).toBeUndefined();
  const note = result.message.result?.structuredContent;
  if (!note?.id || !note.text || !note.createdAt) {
    throw new Error(`create_note returned no note: ${result.body}`);
  }
  expect(result.message.result?.content?.[0]?.text).toBe(`Saved note ${note.id}.`);
  return { id: note.id, text: note.text, createdAt: note.createdAt };
}

async function getNote(id: string): Promise<ToolResult> {
  const result = await callTool("get_note", { id });
  expect(result.message.error, result.body).toBeUndefined();
  return result.message.result ?? {};
}

async function deleteNote(id: string): Promise<ToolResult> {
  const result = await callTool("delete_note", { id });
  expect(result.message.error, result.body).toBeUndefined();
  return result.message.result ?? {};
}

async function listNotes(args: { limit?: number; cursor?: string | null } = {}): Promise<ToolResult> {
  const input: { limit?: number; cursor?: string } = {};
  if (args.limit !== undefined) {
    input.limit = args.limit;
  }
  if (typeof args.cursor === "string") {
    input.cursor = args.cursor;
  }
  const result = await callTool("list_notes", input);
  expect(result.message.error, result.body).toBeUndefined();
  expect(result.message.result?.isError, result.body).toBeUndefined();
  return result.message.result ?? {};
}

async function listTools(): Promise<ToolDescription[]> {
  const result = await callRpc("tools/list", {});
  expect(result.message.error, result.body).toBeUndefined();
  const tools = result.message.result?.tools;
  if (!tools) {
    throw new Error(`tools/list returned no tools: ${result.body}`);
  }
  return tools;
}

async function callTool(
  name: string,
  args: Record<string, unknown>,
): Promise<{ status: number; body: string; message: RpcMessage }> {
  return callRpc("tools/call", { name, arguments: args });
}

async function callRpc(
  method: string,
  params: Record<string, unknown>,
): Promise<{ status: number; body: string; message: RpcMessage }> {
  const id = nextId;
  nextId += 1;
  const response = await exports.default.fetch("http://127.0.0.1/mcp", {
    method: "POST",
    headers: {
      host: "127.0.0.1",
      "content-type": "application/json",
      accept: "application/json, text/event-stream",
    },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id,
      method,
      params,
    }),
  });
  const body = await readUntilResult(response);
  return { status: response.status, body, message: parseRpc(body, id) };
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

async function readUntilResult(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) {
    return response.text();
  }

  const decoder = new TextDecoder();
  let body = "";
  while (true) {
    const { done, value } = await reader.read();
    if (value) {
      body += decoder.decode(value, { stream: !done });
    }
    // Wait for the newline that ends the event. A large tools/list payload
    // arrives in several chunks, and the first chunk is not valid JSON yet.
    if (/(?:^|\n)data: .*\r?\n/.test(body)) {
      await reader.cancel();
      return body;
    }
    if (done) {
      return body;
    }
  }
}

function parseRpc(body: string, id: number): RpcMessage {
  const dataLines = body.split(/\r?\n/).filter((line) => line.startsWith("data: "));
  if (dataLines.length > 0) {
    const messages = dataLines.map(
      (line) => JSON.parse(line.slice("data: ".length)) as RpcMessage,
    );
    return messages.find((entry) => entry.id === id) ?? messages[0] ?? {};
  }
  try {
    return JSON.parse(body) as RpcMessage;
  } catch {
    return {};
  }
}
