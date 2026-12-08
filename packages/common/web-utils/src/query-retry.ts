/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

// TanStack Query's own default.
const MAX_RETRIES = 3;

// A cold search collection takes 2-5 minutes to wake (#1280), and the API
// answers TIMEOUT meanwhile. Retry that for about three minutes: 3s, 6s,
// 12s, then every 20s.
const COLD_START_MAX_RETRIES = 9;
const COLD_START_DELAYS_MS = [3_000, 6_000, 12_000];
const COLD_START_STEADY_DELAY_MS = 20_000;

// Client errors that can come out differently if asked again: a timeout, or
// being told to slow down.
const RETRYABLE_CLIENT_ERRORS = new Set([408, 429]);

// The HTTP status of a tRPC error, which the APIs put in its `data`. An
// answer API Gateway gives itself (an expired session, throttling) isn't
// tRPC's, so its status is only on the response the client kept (#1698).
export const httpStatusOf = (error: unknown): number | undefined => {
  const { data, meta } =
    (error as {
      data?: { httpStatus?: unknown };
      meta?: { response?: { status?: unknown } };
    } | null) ?? {};
  const status = data?.httpStatus ?? meta?.response?.status;
  return typeof status === 'number' ? status : undefined;
};

// The search collection hasn't woken up yet: retriable, unlike a real failure.
export const isColdStart = (error: unknown): boolean =>
  (error as { data?: { code?: string } } | null)?.data?.code === 'TIMEOUT';

// The portals' `retry` for queries (#236). An answer that won't change if
// asked again (not found, forbidden, invalid input, and the like) is shown at
// once instead of after three more tries; a network failure or server error
// is retried as TanStack Query does by default.
export const retryQuery = (failureCount: number, error: unknown): boolean => {
  if (isColdStart(error)) {
    return failureCount < COLD_START_MAX_RETRIES;
  }
  const status = httpStatusOf(error);
  if (
    status !== undefined &&
    status >= 400 &&
    status < 500 &&
    !RETRYABLE_CLIENT_ERRORS.has(status)
  ) {
    return false;
  }
  return failureCount < MAX_RETRIES;
};

// The portals' `retryDelay`: growing delays while the search collection
// wakes, TanStack Query's default backoff otherwise.
export const retryDelayQuery = (failureCount: number, error: unknown) =>
  isColdStart(error)
    ? (COLD_START_DELAYS_MS[failureCount] ?? COLD_START_STEADY_DELAY_MS)
    : Math.min(1_000 * 2 ** failureCount, 30_000);
