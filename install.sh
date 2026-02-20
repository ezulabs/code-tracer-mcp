#!/usr/bin/env bash
set -euo pipefail

echo "Installing code-tracer-mcp..."

npm install
npm run build
npm link

# Register as a global MCP server in Claude Code
claude mcp add code-tracer --scope user -- code-tracer-mcp

echo ""
echo "Done! code-tracer-mcp is now available globally in Claude Code."
echo "Open any TypeScript/Next.js project and use the code-tracer tools."
