/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { TRPCError } from '@trpc/server';

export const invalidCursor = () =>
  new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid cursor' });

// ElectroDB wraps every failed read (throttling, timeouts, AccessDenied, its
// own parse errors) in an ElectroError with the original on `cause`, so the
// wrapper alone says nothing about the cursor. A cursor the table can't read
// (not one it handed out) is either ElectroDB's own parse error or a DynamoDB
// ValidationException about the starting key; anything else is a server fault.
const isCursorFailure = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  (('name' in error && error.name === 'ValidationException') ||
    ('message' in error &&
      typeof error.message === 'string' &&
      error.message.includes('Unable to parse cursor')));

export const isCursorError = (error: unknown) =>
  isCursorFailure(error) ||
  (typeof error === 'object' &&
    error !== null &&
    'cause' in error &&
    isCursorFailure(error.cause));

/**
 * Runs a table read that takes the caller's cursor; a failure that comes from
 * a cursor the table can't read answers 400 "Invalid cursor".
 */
export const withCursor = async <T>(
  cursor: string | undefined,
  read: () => Promise<T>,
) => {
  try {
    return await read();
  } catch (error) {
    throw cursor !== undefined && isCursorError(error)
      ? invalidCursor()
      : error;
  }
};

interface QueryParams {
  KeyConditionExpression?: string;
  ExpressionAttributeNames?: Record<string, string>;
  ExpressionAttributeValues?: Record<string, unknown>;
  IndexName?: string;
}

/**
 * Refuses a cursor that the query it is handed to can't have produced: it
 * must decode to base64url JSON and carry the key the query reads, the exact
 * partition and a sort key inside the range, as `query.params()` states them.
 * A read through an index also carries the table's own `pk` and `sk`.
 */
export const checkQueryCursor = (
  cursor: string | undefined,
  query: { params: () => unknown },
) => {
  if (cursor === undefined) {
    return;
  }
  let key: Record<string, unknown>;
  try {
    key = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    throw invalidCursor();
  }
  if (typeof key !== 'object' || key === null) {
    throw invalidCursor();
  }
  const {
    KeyConditionExpression: condition = '',
    ExpressionAttributeNames: names = {},
    ExpressionAttributeValues: values = {},
    IndexName: index,
  } = query.params() as QueryParams;
  const { [names['#pk'] ?? 'pk']: pk, [names['#sk1'] ?? 'sk']: sk } = key;
  const [low, high] = [values[':sk1'], values[':sk2']];
  const inRange =
    typeof sk === 'string' &&
    (typeof low !== 'string' ||
      (typeof high === 'string'
        ? sk >= low && sk <= high
        : condition.includes('begins_with')
          ? sk.startsWith(low)
          : sk === low));
  if (
    pk !== values[':pk'] ||
    !inRange ||
    (index !== undefined &&
      (typeof key.pk !== 'string' || typeof key.sk !== 'string'))
  ) {
    throw invalidCursor();
  }
};
