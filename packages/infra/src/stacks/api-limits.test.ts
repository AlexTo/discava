/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { publicPerIpRateLimit } from './api-limits.js';

describe('publicPerIpRateLimit', () => {
  it('is unset when the stage sets no limit', () => {
    expect(publicPerIpRateLimit(undefined)).toBeUndefined();
    expect(publicPerIpRateLimit({})).toBeUndefined();
  });

  it('blocks by default, and suggest follows the public limit', () => {
    expect(publicPerIpRateLimit({ publicRateLimitPerIp: 50 })).toEqual({
      publicLimit: 50,
      suggestLimit: 50,
      mode: 'block',
    });
  });

  it('takes the stage values', () => {
    expect(
      publicPerIpRateLimit({
        publicRateLimitPerIp: 50,
        publicSuggestRateLimitPerIp: 90,
        rateLimitMode: 'count',
      }),
    ).toEqual({ publicLimit: 50, suggestLimit: 90, mode: 'count' });
  });
});
