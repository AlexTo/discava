/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import {
  assertSeedableTable,
  parseOutlineCourseIds,
  parseSeedLoadArgs,
} from './args.js';

describe('parseOutlineCourseIds', () => {
  it('takes each id once, ignoring the nx separator', () => {
    expect(parseOutlineCourseIds(['--', 'a', 'b', 'a'])).toEqual(['a', 'b']);
  });

  it('means every course when given none', () => {
    expect(parseOutlineCourseIds([])).toEqual([]);
    expect(parseOutlineCourseIds(['--'])).toEqual([]);
  });

  it('refuses something that is not an id', () => {
    expect(() => parseOutlineCourseIds(['ok', 'a/b'])).toThrow(/"a\/b"/);
  });
});

describe('parseSeedLoadArgs', () => {
  it('takes the user, and whether to clean', () => {
    expect(parseSeedLoadArgs(['--', '--user', 'abc-123'])).toEqual({
      userId: 'abc-123',
      clean: false,
    });
    expect(parseSeedLoadArgs(['--user=abc', '--clean'])).toEqual({
      userId: 'abc',
      clean: true,
    });
  });

  it('refuses a missing or malformed user, and unknown arguments', () => {
    expect(() => parseSeedLoadArgs([])).toThrow(/--user/);
    expect(() => parseSeedLoadArgs(['--user'])).toThrow(/--user/);
    expect(() => parseSeedLoadArgs(['--user', 'a/b'])).toThrow(/--user/);
    expect(() => parseSeedLoadArgs(['--user', 'a', '--all'])).toThrow(
      /"--all"/,
    );
  });
});

describe('assertSeedableTable', () => {
  it('returns a development stage’s table name', () => {
    expect(assertSeedableTable('discava-development-core')).toBe(
      'discava-development-core',
    );
  });

  it('refuses to run without a table, or against a production one', () => {
    expect(() => assertSeedableTable(undefined)).toThrow(/not set/);
    expect(() => assertSeedableTable('')).toThrow(/not set/);
    expect(() => assertSeedableTable('Discava-Production-Core')).toThrow(
      /production/,
    );
  });
});
