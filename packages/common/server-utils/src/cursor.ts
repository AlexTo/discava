/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { TRPCError } from '@trpc/server';

export const invalidCursor = () =>
  new TRPCError({ code: 'BAD_REQUEST', message: 'Invalid cursor' });

// A cursor the table can't read (not one it handed out) is the caller's
// mistake, not a server error.
export const isCursorError = (error: unknown) =>
  typeof error === 'object' &&
  error !== null &&
  (('isElectroError' in error && error.isElectroError === true) ||
    ('name' in error && error.name === 'ValidationException'));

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
