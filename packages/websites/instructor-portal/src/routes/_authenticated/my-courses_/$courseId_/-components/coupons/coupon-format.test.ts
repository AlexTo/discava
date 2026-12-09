/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { type CouponItem, describeExpiry } from './coupon-format';

const coupon = (expiresAt?: string): CouponItem => ({
  code: 'SAVE10',
  type: 'percent',
  value: 10,
  expiresAt,
  redeemedCount: 0,
  enabled: true,
  status: 'active',
});

describe('describeExpiry', () => {
  it('says there is no expiry when none is set', () => {
    expect(describeExpiry(coupon())).toBe('No expiry');
  });

  it('includes the year so a code ending in another year is not mistaken for this year', () => {
    expect(describeExpiry(coupon('2027-03-30T23:59:59.999Z'))).toBe(
      'Ends 30 Mar 2027, UTC',
    );
  });

  it('reads the UTC day, not the local one', () => {
    expect(describeExpiry(coupon('2020-11-23T23:59:59.999Z'))).toBe(
      'Ends 23 Nov 2020, UTC',
    );
  });
});
