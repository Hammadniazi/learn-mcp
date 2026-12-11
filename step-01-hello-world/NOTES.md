Live MCP URL: https://learn-mcp-step-01.hammad-mcp.workers.dev/mcp

# Step 01 notes: Hello World MCP server

A minimal, stateless remote MCP server on Cloudflare Workers with two tools:

- `greet`: takes a required `name` and returns a greeting.
- `get_time`: takes an optional IANA `timezone` (for example `Asia/Karachi`) and returns the current time; UTC if left out.

The handler (`createMcpHandler` from `agents/mcp/server`) is created once at module level. For every request it calls `createServer()`, which builds a fresh `McpServer` (MCP SDK v2, `@modelcontextprotocol/server`) and registers the tools. Nothing about a request is kept in module scope.

## Files

- `src/index.ts`: the Worker and the MCP server (tools live here).
- `test/stateless.test.ts`: Vitest tests that run in the Workers runtime.
- `vitest.config.ts`: runs the tests with `@cloudflare/vitest-plugin`.
- `wrangler.jsonc`: Worker name `learn-mcp-step-01`, entry point, compatibility date.
- `tsconfig.json`, `worker-configuration.d.ts`: TypeScript settings and generated Cloudflare types.
- `claude.png`, `chatgpt.png`: the model calling `greet` in Claude and in ChatGPT.

## Run it locally

Run every command from inside `step-01-hello-world/`.

```bash
npm install
npm run dev
```

The server listens on `http://localhost:8787/mcp`. In a second terminal, open the MCP Inspector:

```bash
npx @modelcontextprotocol/inspector
```

Choose **Streamable HTTP**, enter `http://localhost:8787/mcp`, click **Connect**, then **Tools → List Tools** and run `greet`.

## Test it

```bash
npm run typecheck
npm test
```

The tests send 20 concurrent `greet` calls with different names and check that each reply has its own name (proof the server is stateless), check that an unknown timezone returns a clear error, and check that other paths return 404.

## Deploy it

```bash
npx wrangler login
npm run deploy
```

The first deploy asks you to register a workers.dev subdomain (type only the name, for example `hammad-mcp`). A new subdomain can take a few minutes before the URL works. Test the live URL with the MCP Inspector before adding it to Claude or ChatGPT.

## Connect it

- **Claude:** Customize → Connectors → + Add → Add custom connector, paste the live `/mcp` URL, sign-in method **No sign-in**, then turn it on in a chat under + → Connectors.
- **ChatGPT:** add it as a custom MCP server in ChatGPT Plugins (formerly developer mode), with no authentication.

## Practice questions

Practice: 1 B, 2 D, 3 C, 4 A, 5 A, 6 C, 7 B, 8 A, 9 B, 10 C (7/10; missed 3, 4 and 8)

## Reflection

- What I learned: concept of stateless, how to make MCP, and deploy it, How the host call the tool
- What was hard and how I got past it: reading the code, mcp inspector and cloudflare
- What I will learn next on my own: will try to add 3rd tool
