/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { TRPCError } from '@trpc/server';

/** Where a page of `myEnrolments` ended: the last card's recency and course. */
export interface EnrolmentCursor {
  recency: string;
  courseId: string;
}

const invalid = () =>
  new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid cursor' });

/** A cursor the client hands back as is: base64url JSON `{ r, c }`. */
export const encodeEnrolmentCursor = ({
  recency,
  courseId,
}: EnrolmentCursor): string =>
  Buffer.from(JSON.stringify({ r: recency, c: courseId })).toString(
    'base64url',
  );

export const decodeEnrolmentCursor = (cursor: string): EnrolmentCursor => {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalid();
  }
  if (
    typeof value !== 'object' ||
    value === null ||
    typeof (value as { r?: unknown }).r !== 'string' ||
    typeof (value as { c?: unknown }).c !== 'string'
  ) {
    throw invalid();
  }
  const { r, c } = value as { r: string; c: string };
  return { recency: r, courseId: c };
};

/** Most recent first; the same recency by `courseId`, ascending. */
export const compareByRecency = (
  a: EnrolmentCursor,
  b: EnrolmentCursor,
): number =>
  a.recency === b.recency
    ? a.courseId.localeCompare(b.courseId)
    : b.recency.localeCompare(a.recency);
