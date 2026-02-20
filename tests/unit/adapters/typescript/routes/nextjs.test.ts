import { describe, it, expect } from 'vitest';
import { scanNextJsRoutes } from '../../../../../src/adapters/typescript/routes/nextjs.js';
import path from 'path';

const FIXTURE_DIR = path.join(import.meta.dirname, '../../../../fixtures/sample-project');

describe('scanNextJsRoutes', () => {
  it('discovers App Router routes', () => {
    const routes = scanNextJsRoutes(FIXTURE_DIR);
    const paths = routes.map(r => `${r.method} ${r.path}`);
    expect(paths).toContain('GET /api/users');
    expect(paths).toContain('POST /api/users');
    expect(paths).toContain('POST /api/auth/login');
  });

  it('discovers Pages Router routes', () => {
    const routes = scanNextJsRoutes(FIXTURE_DIR);
    const legacy = routes.find(r => r.path === '/api/legacy');
    expect(legacy).toBeTruthy();
    expect(legacy!.method).toBe('ALL');
    expect(legacy!.discovery).toBe('filesystem');
  });

  it('handles dynamic route segments', () => {
    const routes = scanNextJsRoutes(FIXTURE_DIR);
    const dynamicRoutes = routes.filter(r => r.path.includes(':id'));
    expect(dynamicRoutes.length).toBeGreaterThan(0);
    expect(dynamicRoutes.some(r => r.path === '/api/users/:id')).toBe(true);
  });

  it('sets correct discovery and handler metadata', () => {
    const routes = scanNextJsRoutes(FIXTURE_DIR);
    const getUsers = routes.find(r => r.method === 'GET' && r.path === '/api/users');
    expect(getUsers).toBeTruthy();
    expect(getUsers!.discovery).toBe('filesystem');
    expect(getUsers!.handler).toBe('GET');
    expect(getUsers!.file).toContain('route.ts');
  });
});
