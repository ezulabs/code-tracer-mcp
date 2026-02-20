import { describe, it, expect } from 'vitest';
import { TraceScheduler } from '../../../src/core/scheduler.js';

describe('TraceScheduler', () => {
  it('executes a simple request', async () => {
    const scheduler = new TraceScheduler(3);
    const result = await scheduler.schedule({
      id: 'test-1',
      priority: 'agent',
      execute: async () => 'result-1',
    });
    expect(result).toBe('result-1');
  });

  it('deduplicates identical requests', async () => {
    const scheduler = new TraceScheduler(3);
    let callCount = 0;
    const execute = async () => { callCount++; return 'result'; };

    const p1 = scheduler.schedule({ id: 'same', priority: 'agent', execute });
    const p2 = scheduler.schedule({ id: 'same', priority: 'agent', execute });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toBe('result');
    expect(r2).toBe('result');
    expect(callCount).toBe(1); // Only executed once
  });

  it('serves agent requests before background', async () => {
    const scheduler = new TraceScheduler(1);
    const order: string[] = [];

    // Fill the slot with a slow request
    const blocker = scheduler.schedule({
      id: 'blocker',
      priority: 'background',
      execute: async () => {
        await new Promise(r => setTimeout(r, 100));
        order.push('blocker');
        return 'blocked';
      },
    });

    // Queue a background and an agent request
    const bg = scheduler.schedule({
      id: 'bg',
      priority: 'background',
      execute: async () => { order.push('bg'); return 'bg'; },
    });
    const agent = scheduler.schedule({
      id: 'agent',
      priority: 'agent',
      execute: async () => { order.push('agent'); return 'agent'; },
    });

    await Promise.all([blocker, bg, agent]);

    // Agent should run before background
    const agentIdx = order.indexOf('agent');
    const bgIdx = order.indexOf('bg');
    expect(agentIdx).toBeLessThan(bgIdx);
  });

  it('respects max concurrent limit', async () => {
    const scheduler = new TraceScheduler(2);
    let maxInFlight = 0;
    let currentInFlight = 0;

    const execute = async () => {
      currentInFlight++;
      maxInFlight = Math.max(maxInFlight, currentInFlight);
      await new Promise(r => setTimeout(r, 50));
      currentInFlight--;
      return 'done';
    };

    await Promise.all([
      scheduler.schedule({ id: '1', priority: 'agent', execute }),
      scheduler.schedule({ id: '2', priority: 'agent', execute }),
      scheduler.schedule({ id: '3', priority: 'agent', execute }),
    ]);

    expect(maxInFlight).toBeLessThanOrEqual(2);
  });

  it('reports correct stats', () => {
    const scheduler = new TraceScheduler(3);
    const stats = scheduler.stats();
    expect(stats.inflight).toBe(0);
    expect(stats.agentQueued).toBe(0);
    expect(stats.backgroundQueued).toBe(0);
  });
});
