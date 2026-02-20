import lockfile from 'proper-lockfile';
import fs from 'fs';
import path from 'path';

export class ProcessCoordinator {
  private lockRelease: (() => Promise<void>) | null = null;
  private primary: boolean = false;

  /**
   * Try to acquire the lock. Returns true if this process became primary.
   */
  async tryBecomePrimary(projectRoot: string): Promise<boolean> {
    const lockFilePath = path.join(projectRoot, '.code-tracer.lock');

    // Create the control file if it doesn't exist — proper-lockfile requires it.
    if (!fs.existsSync(lockFilePath)) {
      fs.writeFileSync(lockFilePath, String(process.pid), { encoding: 'utf-8' });
    }

    try {
      const release = await lockfile.lock(lockFilePath, {
        realpath: false,
        stale: 10000,
      });

      this.lockRelease = release;
      this.primary = true;
      return true;
    } catch (err: unknown) {
      if (err instanceof Error && 'code' in err && (err as NodeJS.ErrnoException).code === 'ELOCKED') {
        this.primary = false;
        return false;
      }
      throw err;
    }
  }

  /**
   * Check if this process is primary.
   */
  isPrimary(): boolean {
    return this.primary;
  }

  /**
   * Release the lock (if held).
   */
  async release(): Promise<void> {
    if (this.lockRelease) {
      const releaseFn = this.lockRelease;
      this.lockRelease = null;
      this.primary = false;
      await releaseFn();
    } else {
      this.primary = false;
    }
  }
}
