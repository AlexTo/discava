/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it, vi } from 'vitest';
import { rebuildOutlines } from './rebuild-all.js';

describe('rebuildOutlines', () => {
  it('rebuilds every course once and counts them', async () => {
    const rebuild = vi.fn(async (_courseId: string) => {});
    const log = vi.fn();
    const result = await rebuildOutlines(['a', 'b', 'c'], rebuild, log);
    expect(rebuild.mock.calls.map(([id]) => id).sort()).toEqual([
      'a',
      'b',
      'c',
    ]);
    expect(result).toEqual({ rebuilt: 3, failed: [] });
    expect(log).toHaveBeenCalledWith('[rebuild-course-outlines] Rebuilt a');
    expect(log).toHaveBeenLastCalledWith(
      '[rebuild-course-outlines] Rebuilt 3 of 3 courses',
    );
  });

  it('reports a failing course and carries on with the rest', async () => {
    const rebuild = vi.fn(async (id: string) => {
      if (id === 'b') throw new Error('boom');
    });
    const log = vi.fn();
    const ids = Array.from({ length: 12 }, (_, i) => (i === 1 ? 'b' : `c${i}`));
    const result = await rebuildOutlines(ids, rebuild, log);
    expect(rebuild).toHaveBeenCalledTimes(12);
    expect(result).toEqual({ rebuilt: 11, failed: ['b'] });
    expect(log).toHaveBeenCalledWith(
      '[rebuild-course-outlines] Failed b: boom',
    );
  });
});
