import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

// Minimal stdio MCP server used by test/bin.test.ts. The reply is delayed so the test also proves
// that the client waits for it.
const server = new McpServer({ name: "fixture", version: "1.0.0" });
server.tool("echo", "Echo text", { text: z.string() }, async ({ text }) => {
  await new Promise((resolve) => setTimeout(resolve, 300));
  return { content: [{ type: "text", text }] };
});
await server.connect(new StdioServerTransport());
