https://learn-mcp-step-01.nisahoorainworkersdev.workers.dev/mcp

The Worker `learn-mcp-step-01` is deployed on Cloudflare. It serves two tools at `/mcp`: `greet` and `get_time`.

I tested both tools successfully with MCP Inspector, Claude, and ChatGPT. The test that sends 20 concurrent `greet` requests passed, and each response came back with its own name.

Screenshots are saved in this folder as `claude.png` and `chatgpt.png`.

## Reflection

1. **What I learned.** A remote MCP server is a normal web address that Claude and ChatGPT can call. I built one on Cloudflare with two tools, `greet` and `get_time`, and each request gets its own server so one call cannot mix up another call's name.

2. **What was challenging and how I overcame it.** The first deploy stopped because my Cloudflare account had no `workers.dev` subdomain. I registered one and deployed again. The public URL then failed its HTTPS handshake for about a minute while the certificate was issued. I waited and called the same `/mcp` address again, and both tools answered.

3. **What I want to learn next.** I want to get better at designing tools the model can choose between, so the next step is about tool names, descriptions, and schemas rather than only getting a server online.
