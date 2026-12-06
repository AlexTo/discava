/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { renderWithInstructorApi } from '../../../../../../test/render-with-instructor-api';
import { type CouponItem, todayUtc } from './coupon-format';
import { EditLimitsDialog } from './edit-limits-dialog';

const expired: CouponItem = {
  code: 'PMT-1002-TODAY',
  type: 'percent',
  value: 10,
  expiresAt: '2020-11-23T23:59:59.999Z',
  redeemedCount: 0,
  enabled: true,
  status: 'expired',
};

const nextYear = () => `${Number(todayUtc().slice(0, 4)) + 1}-01-15`;

const renderDialog = (coupon: CouponItem = expired) => {
  const onChanged = vi.fn();
  const rendered = renderWithInstructorApi(
    <EditLimitsDialog
      courseId="course-1"
      coupon={coupon}
      open
      onOpenChange={vi.fn()}
      onChanged={onChanged}
    />,
    { handlers: { 'coupon.update': () => ({}) } },
  );
  return { ...rendered, onChanged };
};

describe('EditLimitsDialog', () => {
  it('saves a new limit on an expired code without sending the expiry', async () => {
    const { calls, user, onChanged } = renderDialog();

    const expiry = screen.getByLabelText('Expires on');
    expect(expiry).toHaveValue('2020-11-23');
    expect(expiry).toBeValid();
    await user.type(screen.getByLabelText('Maximum redemptions'), '5');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(onChanged).toHaveBeenCalledWith(
        'Saved the limits for PMT-1002-TODAY',
      ),
    );
    expect(calls).toEqual([
      {
        path: 'coupon.update',
        input: {
          courseId: 'course-1',
          code: 'PMT-1002-TODAY',
          maxRedemptions: 5,
        },
      },
    ]);
  });

  it('saves a changed expiry on its own', async () => {
    const { calls, user } = renderDialog({ ...expired, maxRedemptions: 8 });

    const expiry = screen.getByLabelText('Expires on');
    await user.clear(expiry);
    await user.type(expiry, nextYear());
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.input).toEqual({
      courseId: 'course-1',
      code: 'PMT-1002-TODAY',
      expiresOn: nextYear(),
      maxRedemptions: 8,
    });
  });

  it('saves both a new expiry and a new limit', async () => {
    const { calls, user } = renderDialog();

    const expiry = screen.getByLabelText('Expires on');
    await user.clear(expiry);
    await user.type(expiry, nextYear());
    await user.type(screen.getByLabelText('Maximum redemptions'), '3');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(calls[0]?.input).toEqual({
      courseId: 'course-1',
      code: 'PMT-1002-TODAY',
      expiresOn: nextYear(),
      maxRedemptions: 3,
    });
  });

  it('flags a changed expiry in the past', async () => {
    const { user } = renderDialog();

    const expiry = screen.getByLabelText('Expires on');
    await user.clear(expiry);
    await user.type(expiry, '2020-01-01');

    expect(expiry).toBeInvalid();
  });
});
