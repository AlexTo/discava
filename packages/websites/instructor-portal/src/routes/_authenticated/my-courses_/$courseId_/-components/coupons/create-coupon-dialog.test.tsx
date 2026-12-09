/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  renderWithInstructorApi,
} from '../../../../../../test/render-with-instructor-api';
import { CreateCouponDialog } from './create-coupon-dialog';

const renderDialog = (create: () => unknown = () => ({ code: 'SAVE10' })) => {
  const onCreated = vi.fn();
  const rendered = renderWithInstructorApi(
    <CreateCouponDialog
      courseId="course-1"
      currency="USD"
      priceAmount={5000}
      open
      onOpenChange={vi.fn()}
      onCreated={onCreated}
    />,
    { handlers: { 'coupon.create': create, 'coupon.list': () => ({}) } },
  );
  return { ...rendered, onCreated };
};

describe('CreateCouponDialog', () => {
  it('flags a short code on the Code field without calling the API', async () => {
    const { calls, user } = renderDialog();

    await user.type(screen.getByLabelText('Code (optional)'), 'UX');
    await user.type(screen.getByLabelText('Percent'), '10');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    const field = screen.getByLabelText('Code (optional)');
    expect(field).toBeInvalid();
    expect(field).toHaveFocus();
    expect(field).toHaveAccessibleDescription(
      'Use 4 to 24 letters, digits or dashes',
    );
    expect(calls).toEqual([]);
  });

  it('flags a fixed amount above the price on the Amount field', async () => {
    const { calls, user } = renderDialog();

    await user.selectOptions(screen.getByLabelText('Type'), 'fixed');
    await user.type(screen.getByLabelText('Amount (USD)'), '999.99');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    const field = screen.getByLabelText('Amount (USD)');
    expect(field).toBeInvalid();
    expect(field).toHaveFocus();
    expect(field).toHaveAccessibleDescription(
      'Enter an amount no higher than the course price, $50.00',
    );
    expect(calls).toEqual([]);
  });

  it('shows a server refusal about the code on the Code field', async () => {
    const { user } = renderDialog(() => {
      throw new ApiError(
        'BAD_REQUEST',
        'code must be 4 to 24 characters of letters, digits and -',
      );
    });

    await user.type(screen.getByLabelText('Code (optional)'), 'ABCD_');
    await user.type(screen.getByLabelText('Percent'), '10');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    const field = screen.getByLabelText('Code (optional)');
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toBeInvalid();
    expect(screen.queryByText("Couldn't create the code")).toBeNull();
  });

  it('shows a server refusal about the amount on the Amount field', async () => {
    const { user } = renderDialog(() => {
      throw new ApiError(
        'BAD_REQUEST',
        "value must not be above the course's price",
      );
    });

    await user.type(screen.getByLabelText('Percent'), '10');
    await user.click(screen.getByRole('button', { name: 'Create' }));

    const field = screen.getByLabelText('Percent');
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toBeInvalid();
    expect(screen.queryByText("Couldn't create the code")).toBeNull();
  });
});
