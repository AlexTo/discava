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
