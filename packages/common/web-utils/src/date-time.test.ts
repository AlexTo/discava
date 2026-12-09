/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime } from './date-time';

describe('formatDate', () => {
  it('writes the month in words, not as 12/5/2026', () => {
    expect(formatDate('2026-12-05T12:00:00.000Z')).toBe('5 Dec 2026');
  });

  it('takes a Date or a timestamp too', () => {
    expect(formatDate(new Date('2026-12-05T12:00:00.000Z'))).toBe('5 Dec 2026');
    expect(formatDate(Date.parse('2026-12-05T12:00:00.000Z'))).toBe(
      '5 Dec 2026',
    );
  });
});

describe('formatDateTime', () => {
  it('adds the time without seconds', () => {
    expect(formatDateTime('2026-12-05T12:06:11.000Z')).toMatch(
      /^\d{1,2} Dec 2026, \d{1,2}:06 [ap]m$/,
    );
  });
});
