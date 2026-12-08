/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { httpStatusOf, retryDelayQuery, retryQuery } from './query-retry';

// As a tRPC client error carries the API's answer.
const trpcError = (httpStatus: number, code: string) =>
  Object.assign(new Error(code), { data: { code, httpStatus } });

describe('retryQuery', () => {
  it('gives up at once on answers that would come out the same', () => {
    for (const [status, code] of [
      [400, 'BAD_REQUEST'],
      [401, 'UNAUTHORIZED'],
      [403, 'FORBIDDEN'],
      [404, 'NOT_FOUND'],
      [409, 'CONFLICT'],
      [412, 'PRECONDITION_FAILED'],
    ] as const) {
      expect(retryQuery(0, trpcError(status, code))).toBe(false);
    }
  });

  it('retries server errors and rate limits up to three times', () => {
    for (const error of [
      trpcError(500, 'INTERNAL_SERVER_ERROR'),
      trpcError(429, 'TOO_MANY_REQUESTS'),
    ]) {
      expect(retryQuery(0, error)).toBe(true);
      expect(retryQuery(2, error)).toBe(true);
      expect(retryQuery(3, error)).toBe(false);
    }
  });

  it('keeps retrying a search cold start for about three minutes', () => {
    const error = trpcError(408, 'TIMEOUT');
    expect(retryQuery(3, error)).toBe(true);
    expect(retryQuery(8, error)).toBe(true);
    expect(retryQuery(9, error)).toBe(false);
    const total = Array.from({ length: 9 }, (_, i) =>
      retryDelayQuery(i, error),
    ).reduce((a, b) => a + b, 0);
    expect(total).toBe(3_000 + 6_000 + 12_000 + 6 * 20_000);
  });

  it('retries a failure with no HTTP answer, such as the network dropping', () => {
    expect(retryQuery(0, new TypeError('Failed to fetch'))).toBe(true);
    expect(retryQuery(3, new TypeError('Failed to fetch'))).toBe(false);
  });
});

describe('httpStatusOf', () => {
  it('reads the status of an answer API Gateway gave itself', () => {
    const gatewayError = (status: number) =>
      Object.assign(new Error('Unable to transform response from server'), {
        meta: { response: { status } },
      });
    expect(httpStatusOf(gatewayError(401))).toBe(401);
    expect(retryQuery(0, gatewayError(401))).toBe(false);
    expect(retryQuery(0, gatewayError(429))).toBe(true);
  });

  it('reads the status a tRPC error carries, and nothing from anything else', () => {
    expect(httpStatusOf(trpcError(404, 'NOT_FOUND'))).toBe(404);
    expect(httpStatusOf(new Error('no data'))).toBeUndefined();
    expect(httpStatusOf(null)).toBeUndefined();
    expect(httpStatusOf({ data: { httpStatus: '404' } })).toBeUndefined();
  });
});

describe('retryDelayQuery', () => {
  it('grows 3s, 6s, 12s then every 20s while the search wakes', () => {
    const error = trpcError(408, 'TIMEOUT');
    expect([0, 1, 2, 3, 4].map((i) => retryDelayQuery(i, error))).toEqual([
      3_000, 6_000, 12_000, 20_000, 20_000,
    ]);
  });

  it('backs off as TanStack Query does for other errors', () => {
    const error = trpcError(500, 'INTERNAL_SERVER_ERROR');
    expect([0, 1, 2].map((i) => retryDelayQuery(i, error))).toEqual([
      1_000, 2_000, 4_000,
    ]);
  });
});
