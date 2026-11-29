#!/usr/bin/env node
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const entry = resolve(dirname(fileURLToPath(import.meta.url)), '../out/mcp/mcp/server.js');
if (!existsSync(entry)) {
  console.error('AL-Dafter MCP is not built. Run "npm run build" first.');
  process.exit(1);
}

await import(pathToFileURL(entry).href);
