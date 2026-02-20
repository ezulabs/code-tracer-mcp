import { describe, it, expect, afterEach } from 'vitest';
import { ProcessCoordinator } from '../../../src/concurrency/coordinator.js';
import fs from 'fs';
import path from 'path';
import os from 'os';

describe('ProcessCoordinator', () => {
  let tmpDir: string;
  const coordinators: ProcessCoordinator[] = [];

  function createTmpDir() {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'coordinator-test-'));
    return tmpDir;
  }

  afterEach(async () => {
    for (const c of coordinators) {
      try { await c.release(); } catch {}
    }
    coordinators.length = 0;
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('first instance becomes primary', async () => {
    const dir = createTmpDir();
    const c1 = new ProcessCoordinator();
    coordinators.push(c1);

    const result = await c1.tryBecomePrimary(dir);
    expect(result).toBe(true);
    expect(c1.isPrimary()).toBe(true);
  });

  it('second instance becomes secondary', async () => {
    const dir = createTmpDir();
    const c1 = new ProcessCoordinator();
    const c2 = new ProcessCoordinator();
    coordinators.push(c1, c2);

    await c1.tryBecomePrimary(dir);
    const result = await c2.tryBecomePrimary(dir);
    expect(result).toBe(false);
    expect(c2.isPrimary()).toBe(false);
  });

  it('releases lock correctly', async () => {
    const dir = createTmpDir();
    const c1 = new ProcessCoordinator();
    const c2 = new ProcessCoordinator();
    coordinators.push(c1, c2);

    await c1.tryBecomePrimary(dir);
    await c1.release();
    expect(c1.isPrimary()).toBe(false);

    // Now c2 should be able to become primary
    const result = await c2.tryBecomePrimary(dir);
    expect(result).toBe(true);
  });

  it('isPrimary returns false initially', () => {
    const c = new ProcessCoordinator();
    coordinators.push(c);
    expect(c.isPrimary()).toBe(false);
  });
});
