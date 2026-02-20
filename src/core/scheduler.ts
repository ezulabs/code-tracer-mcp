export type TracePriority = 'agent' | 'background';

export interface TraceRequest {
  id: string;
  priority: TracePriority;
  execute: (signal: AbortSignal) => Promise<string>;
}

interface InflightEntry {
  promise: Promise<string>;
  controller: AbortController;
  priority: TracePriority;
}

export class TraceScheduler {
  private maxConcurrent: number;
  private inflight: Map<string, InflightEntry>;
  private agentQueue: TraceRequest[];
  private backgroundQueue: TraceRequest[];

  constructor(maxConcurrent: number = 3) {
    this.maxConcurrent = maxConcurrent;
    this.inflight = new Map();
    this.agentQueue = [];
    this.backgroundQueue = [];
  }

  /**
   * Schedule a trace request. Returns the result promise.
   * If an identical request is already inflight, returns the same promise (dedup).
   */
  async schedule(request: TraceRequest): Promise<string> {
    // 1. Check dedup: if request.id already inflight, return existing promise
    const existing = this.inflight.get(request.id);
    if (existing) {
      return existing.promise;
    }

    // Also check if the same ID is already queued — dedup against queued items too
    const existingQueued = this.findQueued(request.id);
    if (existingQueued) {
      return existingQueued;
    }

    // 2. If priority is 'agent' and background traces are running, abort them (preemption)
    if (request.priority === 'agent') {
      this.cancelBackground();
    }

    // 3. Add to appropriate queue and create a promise that resolves when it completes
    const { promise, resolve, reject } = createDeferred<string>();

    const wrappedRequest: TraceRequest & { _resolve: (v: string) => void; _reject: (e: unknown) => void; _promise: Promise<string> } = {
      ...request,
      _resolve: resolve,
      _reject: reject,
      _promise: promise,
    };

    if (request.priority === 'agent') {
      this.agentQueue.push(wrappedRequest);
    } else {
      this.backgroundQueue.push(wrappedRequest);
    }

    // 4. Try to drain the queue
    this.drain();

    return promise;
  }

  /**
   * Cancel all background traces (e.g., when an agent request arrives).
   */
  cancelBackground(): void {
    for (const [id, entry] of this.inflight) {
      if (entry.priority === 'background') {
        entry.controller.abort();
        this.inflight.delete(id);
      }
    }
  }

  /**
   * Get current stats.
   */
  stats(): { inflight: number; agentQueued: number; backgroundQueued: number } {
    return {
      inflight: this.inflight.size,
      agentQueued: this.agentQueue.length,
      backgroundQueued: this.backgroundQueue.length,
    };
  }

  /**
   * Drain the queues: start executing requests up to maxConcurrent.
   */
  private drain(): void {
    while (this.inflight.size < this.maxConcurrent) {
      const next = this.dequeue();
      if (!next) break;
      this.startExecution(next);
    }
  }

  /**
   * Dequeue the next request, prioritizing agent queue over background queue.
   */
  private dequeue(): (TraceRequest & { _resolve: (v: string) => void; _reject: (e: unknown) => void; _promise: Promise<string> }) | undefined {
    if (this.agentQueue.length > 0) {
      return this.agentQueue.shift() as TraceRequest & { _resolve: (v: string) => void; _reject: (e: unknown) => void; _promise: Promise<string> };
    }
    if (this.backgroundQueue.length > 0) {
      return this.backgroundQueue.shift() as TraceRequest & { _resolve: (v: string) => void; _reject: (e: unknown) => void; _promise: Promise<string> };
    }
    return undefined;
  }

  /**
   * Start executing a request: create an AbortController, store it in the inflight map,
   * and handle completion.
   */
  private startExecution(
    request: TraceRequest & { _resolve: (v: string) => void; _reject: (e: unknown) => void; _promise: Promise<string> },
  ): void {
    const controller = new AbortController();

    void request
      .execute(controller.signal)
      .then((result) => {
        request._resolve(result);
        return result;
      })
      .catch((error) => {
        request._reject(error);
        throw error;
      })
      .finally(() => {
        this.inflight.delete(request.id);
        this.drain();
      });

    this.inflight.set(request.id, {
      promise: request._promise,
      controller,
      priority: request.priority,
    });
  }

  /**
   * Find if a request with the given ID is already queued and return its promise.
   */
  private findQueued(id: string): Promise<string> | undefined {
    for (const req of this.agentQueue) {
      const wrapped = req as TraceRequest & { _promise?: Promise<string> };
      if (req.id === id && wrapped._promise) {
        return wrapped._promise;
      }
    }
    for (const req of this.backgroundQueue) {
      const wrapped = req as TraceRequest & { _promise?: Promise<string> };
      if (req.id === id && wrapped._promise) {
        return wrapped._promise;
      }
    }
    return undefined;
  }
}

function createDeferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
