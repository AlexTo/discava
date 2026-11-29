/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import {
  compareByRecency,
  decodeEnrolmentCursor,
  encodeEnrolmentCursor,
} from './enrolment-cursor.js';

const encode = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');

describe('enrolment cursor', () => {
  it('round trips', () => {
    const position = { recency: '2026-10-01T00:00:00.000Z', courseId: 'c1' };
    expect(decodeEnrolmentCursor(encodeEnrolmentCursor(position))).toEqual(
      position,
    );
  });

  it.each([
    ['not base64url JSON', '!!!'],
    ['not JSON', Buffer.from('nope').toString('base64url')],
    ['null', encode(null)],
    ['a string', encode('x')],
    ['a missing course', encode({ r: 'a' })],
    ['a missing recency', encode({ c: 'a' })],
    ['a numeric recency', encode({ r: 1, c: 'a' })],
    ['a numeric course', encode({ r: 'a', c: 1 })],
  ])('rejects %s', (_name, cursor) => {
    expect(() => decodeEnrolmentCursor(cursor)).toThrow(
      expect.objectContaining({
        code: 'BAD_REQUEST',
        message: 'Invalid cursor',
      }),
    );
  });
});

describe('compareByRecency', () => {
  it('orders newest first, then by course ascending on ties', () => {
    const rows = [
      { recency: '2026-10-01', courseId: 'b' },
      { recency: '2026-10-03', courseId: 'z' },
      { recency: '2026-10-01', courseId: 'a' },
      { recency: '2026-10-02', courseId: 'm' },
    ];
    expect(rows.sort(compareByRecency).map((r) => r.courseId)).toEqual([
      'z',
      'm',
      'a',
      'b',
    ]);
  });
});
