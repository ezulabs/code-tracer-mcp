import { watch, type FSWatcher } from 'chokidar';
import path from 'path';

export type WatcherEvent = 'change' | 'add' | 'unlink';
type EventHandler = (filePath: string) => void;

/**
 * Debounced file watcher built on chokidar.
 *
 * Watches specified directories for file changes, filtering by extension,
 * and debounces rapid changes per-file so that multiple saves within the
 * debounce window produce only a single event.
 */
export class FileWatcher {
  private dirs: string[];
  private extensions: Set<string>;
  private debounceMs: number;
  private fsWatcher: FSWatcher | null = null;
  private handlers: Map<WatcherEvent, EventHandler[]> = new Map();
  private debounceTimers: Map<string, NodeJS.Timeout> = new Map();

  constructor(dirs: string[], extensions: string[], debounceMs: number = 500) {
    this.dirs = dirs;
    this.extensions = new Set(extensions);
    this.debounceMs = debounceMs;
  }

  /**
   * Register an event handler for a specific watcher event.
   */
  on(event: WatcherEvent, handler: EventHandler): void {
    const existing = this.handlers.get(event) ?? [];
    existing.push(handler);
    this.handlers.set(event, existing);
  }

  /**
   * Start watching the configured directories.
   */
  start(): void {
    if (this.fsWatcher) return;

    this.fsWatcher = watch(this.dirs, {
      ignored: /(^|[/\\])\.|node_modules/,
      persistent: true,
      ignoreInitial: true,
    });

    this.fsWatcher.on('change', (filePath: string) => {
      this.handleEvent('change', filePath);
    });

    this.fsWatcher.on('add', (filePath: string) => {
      this.handleEvent('add', filePath);
    });

    this.fsWatcher.on('unlink', (filePath: string) => {
      this.handleEvent('unlink', filePath);
    });
  }

  /**
   * Stop watching and clean up all resources.
   */
  async stop(): Promise<void> {
    // Clear all pending debounce timers
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();

    if (this.fsWatcher) {
      await this.fsWatcher.close();
      this.fsWatcher = null;
    }
  }

  /**
   * Handle a raw filesystem event with extension filtering and per-file debouncing.
   */
  private handleEvent(event: WatcherEvent, filePath: string): void {
    const ext = path.extname(filePath);
    if (!this.extensions.has(ext)) return;

    // Create a composite key so the same file can have independent debounce
    // timers for different event types (e.g. add vs change).
    const key = `${event}:${filePath}`;

    // Clear any existing debounce timer for this file+event
    const existingTimer = this.debounceTimers.get(key);
    if (existingTimer) {
      clearTimeout(existingTimer);
    }

    // Set a new debounce timer
    const timer = setTimeout(() => {
      this.debounceTimers.delete(key);
      this.emit(event, filePath);
    }, this.debounceMs);

    this.debounceTimers.set(key, timer);
  }

  /**
   * Emit an event to all registered handlers.
   */
  private emit(event: WatcherEvent, filePath: string): void {
    const handlers = this.handlers.get(event);
    if (!handlers) return;
    for (const handler of handlers) {
      handler(filePath);
    }
  }
}
