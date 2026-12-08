/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ApiError,
  renderWithInstructorApi,
} from '../../../../../test/render-with-instructor-api';
import { DeleteResponseDialog } from './delete-response-dialog';

describe('DeleteResponseDialog', () => {
  it('keeps focus on Delete response while it runs, and after it fails', async () => {
    let fail: () => void = () => {};
    const gate = new Promise<void>((_, reject) => {
      fail = () => reject(new ApiError('PRECONDITION_FAILED', 'Try later'));
    });
    const { user } = renderWithInstructorApi(
      <DeleteResponseDialog
        courseId="course-1"
        reviewerId="r1"
        trigger={<button type="button">Delete response</button>}
      />,
      { handlers: { 'review.deleteResponse': () => gate } },
    );

    await user.click(screen.getByRole('button', { name: 'Delete response' }));
    const confirm = within(screen.getByRole('alertdialog')).getByRole(
      'button',
      { name: 'Delete response' },
    );
    confirm.focus();
    await user.keyboard('{Enter}');

    const pending = await screen.findByRole('button', { name: 'Deleting…' });
    expect(pending).toBe(confirm);
    expect(pending).toHaveFocus();

    fail();
    expect(await screen.findByText('Try later')).toBeVisible();
    expect(
      within(screen.getByRole('alertdialog')).getByRole('button', {
        name: 'Delete response',
      }),
    ).toHaveFocus();
  });
});
