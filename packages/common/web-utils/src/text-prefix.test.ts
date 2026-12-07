/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { textPrefix } from './text-prefix';

describe('textPrefix', () => {
  it('returns text that fits unchanged', () => {
    expect(textPrefix('abc', 3)).toBe('abc');
    expect(textPrefix('', 0)).toBe('');
  });

  it('cuts plain text at the limit', () => {
    expect(textPrefix('abcdef', 4)).toBe('abcd');
  });

  it('never ends in half an emoji', () => {
    // Each 😀 is two UTF-16 units, so 5 would land mid-emoji.
    expect(textPrefix('😀'.repeat(10), 5)).toBe('😀😀');
    expect(textPrefix('a😀', 2)).toBe('a');
  });

  it('keeps a multi-unit character together', () => {
    const family = '👨‍👩‍👧';
    expect(textPrefix(`${family}${family}`, family.length + 1)).toBe(family);
  });
});
