#!/usr/bin/env node
/**
 * MCP server entry point for stdio transport.
 * Run: npm run mcp:stdio  or  npx tsx src/mcp/stdio.ts
 * Configure in your MCP client to spawn this process and communicate via stdin/stdout.
 */

import { runMcpStdio } from "./server.js";

runMcpStdio().catch((err) => {
  console.error(err);
  process.exit(1);
});
