export interface BoundaryPromptParams {
  filePath: string;
  codeSnippet: string; // ~15 lines around the HTTP call
  callLine: number;
  routeList: Array<{ method: string; path: string; file: string }>;
}

export function buildBoundaryPrompt(params: BoundaryPromptParams): string {
  const { filePath, codeSnippet, callLine, routeList } = params;

  const routeSection =
    routeList.length > 0
      ? routeList.map((r) => `- ${r.method} ${r.path} (${r.file})`).join('\n')
      : 'No routes available';

  return `You are analyzing an HTTP call in a TypeScript codebase. Determine which server-side route handles this request.

File: ${filePath}
Code around the HTTP call (line ${callLine}):
\`\`\`typescript
${codeSnippet}
\`\`\`

Available routes:
${routeSection}

Respond in JSON format:
{
  "matchedRoute": "\${method} \${path}" or null,
  "confidence": 0.0-1.0,
  "reasoning": "brief explanation"
}`;
}
