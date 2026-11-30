/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { withCursor } from './cursor.js';

describe('withCursor', () => {
  it('returns what the read returns', async () => {
    await expect(withCursor('c', async () => 1)).resolves.toBe(1);
  });

  it('answers BAD_REQUEST for an ElectroDB error on a caller cursor', async () => {
    await expect(
      withCursor('abc', async () => {
        throw Object.assign(new Error('Unknown error'), {
          isElectroError: true,
          cause: new Error('Unable to parse cursor'),
        });
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'Invalid cursor' });
  });

  it('answers BAD_REQUEST for a DynamoDB ValidationException', async () => {
    await expect(
      withCursor('e30', async () => {
        throw Object.assign(new Error('Unknown error'), {
          isElectroError: true,
          name: 'ElectroError',
          cause: Object.assign(new Error('starting key is invalid'), {
            name: 'ValidationException',
          }),
        });
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('keeps other errors, and errors with no cursor', async () => {
    const boom = new Error('boom');
    await expect(
      withCursor('abc', async () => {
        throw boom;
      }),
    ).rejects.toBe(boom);
    const throttled = Object.assign(new Error('Unknown error'), {
      isElectroError: true,
      name: 'ElectroError',
      cause: Object.assign(new Error('slow down'), {
        name: 'ThrottlingException',
      }),
    });
    await expect(
      withCursor('valid', async () => {
        throw throttled;
      }),
    ).rejects.toBe(throttled);
    const invalid = Object.assign(new Error('Unable to parse cursor'), {
      isElectroError: true,
    });
    await expect(
      withCursor(undefined, async () => {
        throw invalid;
      }),
    ).rejects.toBe(invalid);
  });
});
