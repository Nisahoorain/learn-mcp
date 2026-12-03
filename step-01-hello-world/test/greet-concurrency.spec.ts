import { exports } from "cloudflare:workers";
import { describe, expect, it } from "vitest";

// Names are fixed width so one name is never a substring of another.
const NAMES = Array.from(
  { length: 20 },
  (_, index) => `name-${String(index).padStart(2, "0")}`,
);

interface GreetResult {
  content: { type: string; text: string }[];
  structuredContent: { greeting: string };
}

interface RpcMessage {
  id?: number | string | null;
  result?: GreetResult;
  error?: { message?: string };
}

/**
 * The handler builds a new McpServer for every request. These calls run
 * together so a shared server would connect a second transport while the
 * first is still open, and the greetings would no longer match each caller.
 */
describe("greet", () => {
  it("returns that caller's own name for 20 concurrent calls", async () => {
    const greetings = await Promise.all(
      NAMES.map((name, index) => callGreet(name, index + 1)),
    );

    greetings.forEach((greeting, index) => {
      expect(greeting).toBe(`Hello, ${NAMES[index]}!`);
    });
  });
});

async function callGreet(name: string, id: number): Promise<string> {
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
      method: "tools/call",
      params: {
        name: "greet",
        arguments: { name },
      },
    }),
  });

  // The handler answers over SSE and may keep the stream open. Read until
  // the result arrives, then cancel so the test does not wait for close.
  const body = await readUntilResult(response);
  expect(response.status, body).toBe(200);

  const message = rpcMessage(body, id);
  const text = message.result?.content[0]?.text;
  const greeting = message.result?.structuredContent.greeting;
  expect(text).toBe(greeting);
  if (greeting === undefined) {
    throw new Error(`greet returned no greeting: ${body}`);
  }
  return greeting;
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
    const line = body.split(/\r?\n/).find((entry) => entry.startsWith("data: "));
    if (line) {
      await reader.cancel();
      return body;
    }
    if (done) {
      return body;
    }
  }
}

function rpcMessage(body: string, id: number): RpcMessage {
  const messages = body
    .split(/\r?\n/)
    .filter((line) => line.startsWith("data: "))
    .map((line) => JSON.parse(line.slice("data: ".length)) as RpcMessage);

  const message = messages.find((entry) => entry.id === id);
  if (!message) {
    throw new Error(`No JSON-RPC message for id ${id}: ${body}`);
  }
  if (message.error) {
    throw new Error(message.error.message ?? `JSON-RPC error for id ${id}`);
  }
  return message;
}
