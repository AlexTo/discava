/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { searchText } from './search-text';

describe('searchText', () => {
  it('keeps text, and reads a parsed number or boolean as its text', () => {
    expect(searchText('linear')).toBe('linear');
    expect(searchText(2024)).toBe('2024');
    expect(searchText(42)).toBe('42');
    expect(searchText(true)).toBe('true');
  });

  it('ignores anything else', () => {
    expect(searchText(undefined)).toBeUndefined();
    expect(searchText(null)).toBeUndefined();
    expect(searchText({ a: 1 })).toBeUndefined();
    expect(searchText(['a'])).toBeUndefined();
  });
});
