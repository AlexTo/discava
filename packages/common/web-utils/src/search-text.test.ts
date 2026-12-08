/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { parseSearch, searchText, stringifySearch } from './search-text';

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

describe('parseSearch', () => {
  it.each(['3.10', '1e3', 'null', 'true', '12345678901234567890', '2024'])(
    'keeps ?query=%s, ?q=%s and ?title=%s as typed',
    (text) => {
      expect(parseSearch(`?title=${text}`)).toEqual({ title: text });
      expect(parseSearch(`?query=${text}`)).toEqual({ query: text });
      expect(parseSearch(`?q=${text}`)).toEqual({ q: text });
    },
  );

  it('decodes spaces and escapes in free text', () => {
    expect(parseSearch('?query=linear+algebra%20%26%20more')).toEqual({
      query: 'linear algebra & more',
    });
  });

  it('still parses other keys as the router does', () => {
    expect(parseSearch('?query=3.10&page=2&free=true')).toEqual({
      query: '3.10',
      page: 2,
      free: true,
    });
  });
});

describe('stringifySearch', () => {
  it('writes free text without quoting it', () => {
    expect(stringifySearch({ query: '3.10' })).toBe('?query=3.10');
    expect(stringifySearch({ q: 'null' })).toBe('?q=null');
    expect(stringifySearch({ title: '2024' })).toBe('?title=2024');
  });

  it('round-trips free text beside other keys', () => {
    const search = { query: 'a b&c', page: 2 };
    expect(parseSearch(stringifySearch(search))).toEqual(search);
  });

  it('writes nothing for an empty search', () => {
    expect(stringifySearch({})).toBe('');
  });
});
