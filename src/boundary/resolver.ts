import Anthropic from '@anthropic-ai/sdk';
import type { Route } from '../adapters/interface.js';
import type { HaikuCache } from './cache.js';
import { buildBoundaryPrompt } from './prompt.js';

export interface BoundaryResult {
  matchedRoute: string | null; // e.g. "POST /api/auth/login"
  targetFile: string | null; // the file that handles the route
  confidence: number;
  cached: boolean;
}

export class BoundaryResolver {
  constructor(
    private anthropicApiKey: string | null, // null = no Haiku available, skip
    private cache: HaikuCache,
    private routes: Route[],
  ) {}

  async resolve(
    filePath: string,
    content: string,
    callLine: number,
  ): Promise<BoundaryResult> {
    // 1. Extract ~15 lines around callLine
    const lines = content.split('\n');
    const start = Math.max(0, callLine - 8);
    const end = Math.min(lines.length, callLine + 7);
    const codeSnippet = lines.slice(start, end).join('\n');

    // 2. Build route list for the prompt
    const routeList = this.routes.map((r) => ({
      method: r.method,
      path: r.path,
      file: r.file,
    }));

    // 3. Build the prompt
    const prompt = buildBoundaryPrompt({
      filePath,
      codeSnippet,
      callLine,
      routeList,
    });

    // 4. Compute context hash (code snippet + route list)
    const contextContent = codeSnippet + '\n' + JSON.stringify(routeList);
    const contextHash = await this.cache.computeHash(contextContent);

    // 5. Check cache
    const cached = this.cache.get(contextHash);
    if (cached) {
      const targetFile = this.findTargetFile(cached.matchedRoute);
      return {
        matchedRoute: cached.matchedRoute,
        targetFile,
        confidence: cached.confidence,
        cached: true,
      };
    }

    // 6. If no API key, return empty result
    if (!this.anthropicApiKey) {
      return {
        matchedRoute: null,
        targetFile: null,
        confidence: 0,
        cached: false,
      };
    }

    // 7. Call Claude Haiku
    const client = new Anthropic({ apiKey: this.anthropicApiKey });
    const response = await client.messages.create({
      model: 'claude-haiku-3',
      max_tokens: 256,
      messages: [{ role: 'user', content: prompt }],
    });

    // 8. Parse JSON from response
    const textBlock = response.content.find((block) => block.type === 'text');
    const responseText = textBlock ? textBlock.text : '';

    let matchedRoute: string | null = null;
    let confidence = 0;

    try {
      // Try to extract JSON from the response (it may be wrapped in markdown code blocks)
      const jsonMatch = responseText.match(/\{[\s\S]*\}/);
      if (jsonMatch) {
        const parsed = JSON.parse(jsonMatch[0]) as {
          matchedRoute?: string | null;
          confidence?: number;
          reasoning?: string;
        };
        matchedRoute = parsed.matchedRoute ?? null;
        confidence = parsed.confidence ?? 0;
      }
    } catch {
      // If JSON parsing fails, leave defaults
    }

    // 9. Cache the result
    const routeHash = await this.cache.computeHash(JSON.stringify(routeList));
    const resultPayload = JSON.stringify({ matchedRoute, confidence });
    this.cache.set(contextHash, routeHash, {
      matchedRoute,
      confidence,
      response: resultPayload,
    });

    // 10. Return BoundaryResult
    const targetFile = this.findTargetFile(matchedRoute);
    return {
      matchedRoute,
      targetFile,
      confidence,
      cached: false,
    };
  }

  private findTargetFile(matchedRoute: string | null): string | null {
    if (!matchedRoute) return null;

    // matchedRoute is like "POST /api/auth/login"
    const parts = matchedRoute.split(' ');
    if (parts.length < 2) return null;

    const [method, routePath] = parts;
    const route = this.routes.find(
      (r) => r.method === method && r.path === routePath,
    );
    return route?.file ?? null;
  }
}
