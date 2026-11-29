/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it, vi } from 'vitest';
import { batchGetByCourse, mapLimited } from './batch-get.js';

const rec = (courseId: string) => ({ courseId });
const noSleep = async () => {};

describe('batchGetByCourse', () => {
  it('matches results by courseId, whatever their order', async () => {
    const get = (keys: { courseId: string }[]) => ({
      go: async () => ({
        data: keys.map(({ courseId }) => rec(courseId)).reverse(),
        unprocessed: [],
      }),
    });
    const found = await batchGetByCourse(get, ['a', 'b', 'c'], noSleep);
    expect([...found.keys()].sort()).toEqual(['a', 'b', 'c']);
  });

  it('chunks keys in hundreds and reads each once', async () => {
    const sizes: number[] = [];
    const get = (keys: { courseId: string }[]) => ({
      go: async () => {
        sizes.push(keys.length);
        return {
          data: keys.map(({ courseId }) => rec(courseId)),
          unprocessed: [],
        };
      },
    });
    const ids = Array.from({ length: 230 }, (_, i) => `c${i}`);
    expect((await batchGetByCourse(get, [...ids, 'c0'], noSleep)).size).toBe(
      230,
    );
    expect(sizes).toEqual([100, 100, 30]);
  });

  it('retries unprocessed keys', async () => {
    const calls: string[][] = [];
    const get = (keys: { courseId: string }[]) => ({
      go: async () => {
        calls.push(keys.map((k) => k.courseId));
        return calls.length === 1
          ? { data: [rec('a')], unprocessed: [{ courseId: 'b' }] }
          : { data: [rec('b')], unprocessed: [] };
      },
    });
    const sleep = vi.fn(noSleep);
    const found = await batchGetByCourse(get, ['a', 'b'], sleep);
    expect(calls).toEqual([['a', 'b'], ['b']]);
    expect([...found.keys()]).toEqual(['a', 'b']);
    expect(sleep).toHaveBeenCalledTimes(1);
  });

  it('throws when keys stay unprocessed', async () => {
    const get = () => ({
      go: async () => ({ data: [], unprocessed: [{ courseId: 'a' }] }),
    });
    await expect(batchGetByCourse(get, ['a'], noSleep)).rejects.toThrow(
      /Could not read 1 records/,
    );
  });

  it('leaves a missing record out', async () => {
    const get = () => ({ go: async () => ({ data: [], unprocessed: [] }) });
    expect((await batchGetByCourse(get, ['a'], noSleep)).size).toBe(0);
  });
});

describe('mapLimited', () => {
  it('keeps the order and never runs more than the limit at once', async () => {
    let running = 0;
    let peak = 0;
    const out = await mapLimited([1, 2, 3, 4, 5, 6], 2, async (n) => {
      running++;
      peak = Math.max(peak, running);
      await new Promise((r) => setTimeout(r, 1));
      running--;
      return n * 2;
    });
    expect(out).toEqual([2, 4, 6, 8, 10, 12]);
    expect(peak).toBe(2);
  });
});
