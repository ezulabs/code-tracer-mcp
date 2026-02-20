import { describe, it, expect } from 'vitest';
import { scanCodeRoutes } from '../../../../../src/adapters/typescript/routes/express.js';
import path from 'path';

const FIXTURE_DIR = path.join(import.meta.dirname, '../../../../fixtures/sample-project');

describe('scanCodeRoutes', () => {
  it('discovers Express-style routes from fixture', () => {
    const files = [path.join(FIXTURE_DIR, 'server/express-app.ts')];
    const routes = scanCodeRoutes(FIXTURE_DIR, files);
    const paths = routes.map(r => `${r.method} ${r.path}`);
    expect(paths).toContain('GET /api/health');
    expect(paths).toContain('POST /api/login');
  });

  it('sets correct metadata', () => {
    const files = [path.join(FIXTURE_DIR, 'server/express-app.ts')];
    const routes = scanCodeRoutes(FIXTURE_DIR, files);
    const health = routes.find(r => r.path === '/api/health');
    expect(health).toBeTruthy();
    expect(health!.discovery).toBe('code_pattern');
    expect(health!.method).toBe('GET');
  });

  it('extracts line numbers', () => {
    const files = [path.join(FIXTURE_DIR, 'server/express-app.ts')];
    const routes = scanCodeRoutes(FIXTURE_DIR, files);
    for (const route of routes) {
      expect(route.line).toBeGreaterThan(0);
    }
  });

  it('handles Hono-style routes', () => {
    const code = `
const hono = new Hono();
hono.get('/users', (c) => c.json([]));
hono.post('/users', (c) => c.json({}));
`;
    // Write inline content to a temp approach — instead, just test the regex matching
    // by providing a file with the content
    const routes = scanCodeRoutes(FIXTURE_DIR, [], [
      { filePath: 'server/hono-app.ts', content: code }
    ]);
    const paths = routes.map(r => `${r.method} ${r.path}`);
    expect(paths).toContain('GET /users');
    expect(paths).toContain('POST /users');
  });
});
