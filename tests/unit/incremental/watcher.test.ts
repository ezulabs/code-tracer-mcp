import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { FileWatcher } from '../../../src/incremental/watcher.js';
import fs from 'fs';
import path from 'path';
import os from 'os';

describe('FileWatcher', () => {
  let tmpDir: string;
  let watcher: FileWatcher;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'watcher-test-'));
  });

  afterEach(async () => {
    if (watcher) await watcher.stop();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('emits change event on file modification', async () => {
    const testFile = path.join(tmpDir, 'test.ts');
    fs.writeFileSync(testFile, 'const a = 1;');

    // Use a generous debounce to coalesce multiple OS-level events from
    // a single writeFileSync (macOS FSEvents may fire more than once).
    watcher = new FileWatcher([tmpDir], ['.ts'], 500);
    watcher.start();

    const changes: string[] = [];
    watcher.on('change', (filePath) => changes.push(filePath));

    // Wait for watcher to initialize
    await new Promise(r => setTimeout(r, 500));

    fs.writeFileSync(testFile, 'const a = 2;');

    // Wait for debounce to settle
    await new Promise(r => setTimeout(r, 800));

    expect(changes.length).toBe(1);
    expect(changes[0]).toBe(testFile);
  });

  it('debounces rapid changes to the same file', async () => {
    const testFile = path.join(tmpDir, 'test.ts');
    fs.writeFileSync(testFile, 'const a = 1;');

    watcher = new FileWatcher([tmpDir], ['.ts'], 500);
    watcher.start();

    const changes: string[] = [];
    watcher.on('change', (filePath) => changes.push(filePath));

    await new Promise(r => setTimeout(r, 500));

    // Rapid writes -- all within 100ms, well under the 500ms debounce
    fs.writeFileSync(testFile, 'const a = 2;');
    await new Promise(r => setTimeout(r, 50));
    fs.writeFileSync(testFile, 'const a = 3;');
    await new Promise(r => setTimeout(r, 50));
    fs.writeFileSync(testFile, 'const a = 4;');

    // Wait for debounce to fire
    await new Promise(r => setTimeout(r, 800));

    expect(changes.length).toBe(1);
  });

  it('emits add event for new files', async () => {
    watcher = new FileWatcher([tmpDir], ['.ts'], 300);
    watcher.start();

    const added: string[] = [];
    watcher.on('add', (filePath) => added.push(filePath));

    await new Promise(r => setTimeout(r, 500));

    const newFile = path.join(tmpDir, 'new.ts');
    fs.writeFileSync(newFile, 'export const x = 1;');

    await new Promise(r => setTimeout(r, 600));

    expect(added.length).toBe(1);
    expect(added[0]).toBe(newFile);
  });

  it('emits unlink event for deleted files', async () => {
    const testFile = path.join(tmpDir, 'test.ts');
    fs.writeFileSync(testFile, 'const a = 1;');

    watcher = new FileWatcher([tmpDir], ['.ts'], 300);
    watcher.start();

    const unlinked: string[] = [];
    watcher.on('unlink', (filePath) => unlinked.push(filePath));

    await new Promise(r => setTimeout(r, 500));

    fs.unlinkSync(testFile);

    await new Promise(r => setTimeout(r, 600));

    expect(unlinked.length).toBe(1);
    expect(unlinked[0]).toBe(testFile);
  });

  it('ignores files with non-matching extensions', async () => {
    watcher = new FileWatcher([tmpDir], ['.ts'], 300);
    watcher.start();

    const changes: string[] = [];
    watcher.on('change', (filePath) => changes.push(filePath));
    watcher.on('add', (filePath) => changes.push(filePath));

    await new Promise(r => setTimeout(r, 500));

    fs.writeFileSync(path.join(tmpDir, 'readme.md'), 'Hello');

    await new Promise(r => setTimeout(r, 600));

    expect(changes.length).toBe(0);
  });
});
