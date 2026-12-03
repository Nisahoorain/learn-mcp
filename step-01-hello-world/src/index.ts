import { McpServer } from "@modelcontextprotocol/server";
import { createMcpHandler } from "agents/mcp/server";
import { z } from "zod";

const greetInput = z.object({
  name: z
    .string()
    .trim()
    .min(1)
    .max(80)
    .describe("Name of the person to greet."),
});

const greetOutput = z.object({
  greeting: z.string().describe("A short greeting that includes the name."),
});

const getTimeInput = z.object({
  timezone: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .describe(
      'IANA timezone name, such as "Asia/Karachi" or "America/New_York". Omit this field for UTC.',
    )
    .optional(),
});

const getTimeOutput = z.object({
  timezone: z.string().describe("IANA timezone used for the formatted time."),
  iso: z.string().describe("Current time as an ISO-8601 UTC timestamp."),
  formatted: z.string().describe("Current time written in the chosen timezone."),
});

const readOnlyTool = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false,
} as const;

function timeInZone(timezone: string): {
  timezone: string;
  iso: string;
  formatted: string;
} {
  const now = new Date();
  const formatted = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    dateStyle: "full",
    timeStyle: "long",
  }).format(now);

  return {
    timezone,
    iso: now.toISOString(),
    formatted,
  };
}

function unknownTimezone(timezone: string) {
  return {
    isError: true as const,
    content: [
      {
        type: "text" as const,
        text: `"${timezone}" is not a valid IANA timezone. Use a name such as "Asia/Karachi" or "America/New_York", or omit timezone for UTC.`,
      },
    ],
  };
}

/**
 * Builds a new server for one request. The handler calls this on every
 * request, so tool registration never shares state with another call.
 */
function createServer() {
  const server = new McpServer(
    { name: "learn-mcp-step-01", version: "0.1.0" },
    {
      instructions:
        "Use greet to greet someone by name. Use get_time for the current time. get_time uses UTC when timezone is omitted, and an IANA timezone name when one is given.",
    },
  );

  server.registerTool(
    "greet",
    {
      title: "Greet",
      description:
        "Return a friendly greeting for a person. Use this when the user wants to say hello to someone by name.",
      inputSchema: greetInput,
      outputSchema: greetOutput,
      annotations: readOnlyTool,
    },
    async ({ name }) => {
      const greeting = `Hello, ${name}!`;
      return {
        content: [{ type: "text", text: greeting }],
        structuredContent: { greeting },
      };
    },
  );

  server.registerTool(
    "get_time",
    {
      title: "Get time",
      description:
        "Return the current time. Pass an IANA timezone to format the time in that zone. Omit timezone to use UTC.",
      inputSchema: getTimeInput,
      outputSchema: getTimeOutput,
      annotations: readOnlyTool,
    },
    async ({ timezone }) => {
      const zone = timezone ?? "UTC";
      try {
        const output = timeInZone(zone);
        return {
          content: [
            {
              type: "text",
              text: `The current time in ${output.timezone} is ${output.formatted} (${output.iso}).`,
            },
          ],
          structuredContent: output,
        };
      } catch (error) {
        if (error instanceof RangeError) {
          return unknownTimezone(zone);
        }
        throw error;
      }
    },
  );

  return server;
}

// Created once when the Worker starts. It stores no request data: each
// request gets a fresh server from createServer().
const mcpHandler = createMcpHandler(createServer, { route: "/mcp" });

export default {
  fetch(request: Request, env: Env, ctx: ExecutionContext) {
    return mcpHandler(request, env, ctx);
  },
};
