/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { checkQueryCursor, withCursor } from './cursor.js';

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

describe('checkQueryCursor', () => {
  const encode = (key: unknown) =>
    Buffer.from(JSON.stringify(key)).toString('base64url');
  const prefixed = (index?: string) => ({
    params: () => ({
      KeyConditionExpression: '#pk = :pk and begins_with(#sk1, :sk1)',
      ExpressionAttributeNames: { '#pk': 'pk', '#sk1': 'sk' },
      ExpressionAttributeValues: { ':pk': 'P#c1', ':sk1': 'S#a#' },
      IndexName: index,
    }),
  });
  const between = {
    params: () => ({
      KeyConditionExpression: '#pk = :pk and #sk1 BETWEEN :sk1 AND :sk2',
      ExpressionAttributeNames: { '#pk': 'pk', '#sk1': 'sk' },
      ExpressionAttributeValues: {
        ':pk': 'P#c1',
        ':sk1': 'L#a',
        ':sk2': 'L#b~',
      },
    }),
  };

  it('accepts no cursor and a cursor of the query', () => {
    expect(() => checkQueryCursor(undefined, prefixed())).not.toThrow();
    expect(() =>
      checkQueryCursor(encode({ pk: 'P#c1', sk: 'S#a#1' }), prefixed()),
    ).not.toThrow();
    expect(() =>
      checkQueryCursor(encode({ pk: 'P#c1', sk: 'L#a5' }), between),
    ).not.toThrow();
  });

  it.each([
    ['not base64url JSON', 'garbage'],
    ['a JSON scalar', encode(5)],
    ['null', encode(null)],
    [
      'a partition that only contains the id',
      encode({ pk: 'xP#c1', sk: 'S#a#1' }),
    ],
    ['another partition', encode({ pk: 'P#c2', sk: 'S#a#1' })],
    ['no sort key', encode({ pk: 'P#c1' })],
    ['a sort key outside the prefix', encode({ pk: 'P#c1', sk: 'S#b#1' })],
  ])('refuses %s', (_, cursor) => {
    expect(() => checkQueryCursor(cursor, prefixed())).toThrow(
      'Invalid cursor',
    );
  });

  it('refuses a sort key outside the range', () => {
    expect(() =>
      checkQueryCursor(encode({ pk: 'P#c1', sk: 'L#c' }), between),
    ).toThrow('Invalid cursor');
  });

  it('wants the table key as well on an index', () => {
    const index = {
      params: () => ({
        ...prefixed('i').params(),
        ExpressionAttributeNames: { '#pk': 'gsi1pk', '#sk1': 'gsi1sk' },
      }),
    };
    const key = { gsi1pk: 'P#c1', gsi1sk: 'S#a#1' };
    expect(() => checkQueryCursor(encode(key), index)).toThrow(
      'Invalid cursor',
    );
    expect(() =>
      checkQueryCursor(encode({ ...key, pk: 'x', sk: 'y' }), index),
    ).not.toThrow();
  });
});
