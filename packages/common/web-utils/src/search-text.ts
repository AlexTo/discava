/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  defaultParseSearch,
  defaultStringifySearch,
} from '@tanstack/react-router';

// The router's search parser turns ?query=2024 into a number and ?query=true
// into a boolean; free text keeps those as the text that was typed.
export const searchText = (value: unknown): string | undefined =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : undefined;

// The router's default parser JSON-parses every value, so ?query=3.10 arrives
// as 3.1 and ?query=null as null (the admin portal's course search is `title`). These keys hold free text: they are read and
// written as the plain string, and every other key keeps the default handling.
const TEXT_KEYS: readonly string[] = ['query', 'q', 'title'];

export const parseSearch = (search: string): Record<string, unknown> => {
  const parsed: Record<string, unknown> = defaultParseSearch(search);
  const params = new URLSearchParams(search);
  for (const key of TEXT_KEYS) {
    const value = params.get(key);
    if (value !== null) parsed[key] = value;
  }
  return parsed;
};

export const stringifySearch = (search: Record<string, unknown>): string => {
  // One key at a time, so the address keeps the order the keys came in.
  const parts = Object.entries(search).map(([key, value]) =>
    TEXT_KEYS.includes(key) && typeof value === 'string'
      ? new URLSearchParams({ [key]: value }).toString()
      : defaultStringifySearch({ [key]: value }).replace(/^\?/, ''),
  );
  const joined = parts.filter(Boolean).join('&');
  return joined ? `?${joined}` : '';
};
