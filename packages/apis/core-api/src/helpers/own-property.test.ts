/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { ownValue } from './own-property.js';

describe('ownValue', () => {
  it('returns an own value', () => {
    expect(ownValue({ q1: 1 }, 'q1')).toBe(1);
  });

  it.each(['missing', 'constructor', 'hasOwnProperty', 'toString'])(
    'returns undefined for %s when it is not an own key',
    (key) => {
      expect(ownValue({ q1: 1 }, key)).toBeUndefined();
    },
  );

  it('returns the fallback for a key that is not an own key', () => {
    expect(ownValue({ q1: 1 }, 'constructor', 0)).toBe(0);
    expect(ownValue({ q1: 1 }, 'q1', 0)).toBe(1);
  });

  it('returns an own value even when its key names a prototype member', () => {
    expect(ownValue({ constructor: 2 }, 'constructor')).toBe(2);
  });
});
