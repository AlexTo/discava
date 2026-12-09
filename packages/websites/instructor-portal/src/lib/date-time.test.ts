/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime } from './date-time';

describe('formatDateTime', () => {
  it('shows a medium en-AU date and a short time, without seconds', () => {
    const text = formatDateTime('2026-11-22T08:43:57.000Z');

    expect(text).toMatch(/^2[123] Nov 2026, \d{1,2}:43\s(am|pm)$/);
  });
});

describe('formatDate', () => {
  it('shows a medium en-AU date, never all-numeric', () => {
    expect(formatDate('2026-12-08T10:00:00.000Z')).toMatch(/^(8|9) Dec 2026$/);
  });
});
