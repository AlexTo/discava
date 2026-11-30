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
        throw Object.assign(new Error('Unable to parse cursor'), {
          isElectroError: true,
        });
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST', message: 'Invalid cursor' });
  });

  it('answers BAD_REQUEST for a DynamoDB ValidationException', async () => {
    await expect(
      withCursor('e30', async () => {
        throw Object.assign(new Error('starting key is invalid'), {
          name: 'ValidationException',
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
    const electro = Object.assign(new Error('x'), { isElectroError: true });
    await expect(
      withCursor(undefined, async () => {
        throw electro;
      }),
    ).rejects.toBe(electro);
  });
});
