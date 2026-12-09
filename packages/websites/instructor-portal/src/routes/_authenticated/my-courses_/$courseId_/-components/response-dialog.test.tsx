/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ApiError,
  type Handler,
  renderWithInstructorApi,
} from '../../../../../test/render-with-instructor-api';
import { ResponseDialog } from './response-dialog';

const renderDialog = (handlers: Record<string, Handler> = {}) =>
  renderWithInstructorApi(
    <ResponseDialog
      courseId="course-1"
      reviewerId="r1"
      reviewerName="Sam"
      existing="Thanks"
      trigger={<button type="button">Edit response</button>}
    />,
    { handlers },
  );

describe('ResponseDialog', () => {
  it('Cancel resets what was typed, and the saved response shows again', async () => {
    const { user } = renderDialog();
    const open = () =>
      user.click(screen.getByRole('button', { name: 'Edit response' }));

    await open();
    await user.type(screen.getByLabelText('Response'), ' a lot');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await open();

    expect(screen.getByLabelText('Response')).toHaveValue('Thanks');
  });

  it('asks on Escape with changes, and closes at once without', async () => {
    const { user } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Edit response' }));
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit response' }));
    await user.type(screen.getByLabelText('Response'), '!');
    await user.keyboard('{Escape}');
    expect(screen.getByText('Discard unsaved changes?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Response')).toHaveValue('Thanks!');
  });

  it('keeps Save response usable when empty, and refuses it with an error on the field', async () => {
    const { user, calls } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'Edit response' }));
    const field = screen.getByLabelText('Response');
    await user.clear(field);
    const save = screen.getByRole('button', { name: 'Save response' });
    expect(save).not.toBeDisabled();
    await user.click(save);

    const error = screen.getByText('Write a response');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field.getAttribute('aria-describedby')).toContain(error.id);
    expect(field).toHaveFocus();
    expect(calls.some((c) => c.path === 'review.respond')).toBe(false);
  });

  it('keeps focus on Save response while it saves, and after it fails', async () => {
    let fail: () => void = () => {};
    const gate = new Promise<void>((_, reject) => {
      fail = () => reject(new ApiError('PRECONDITION_FAILED', 'Try later'));
    });
    const { user } = renderDialog({ 'review.respond': () => gate });

    await user.click(screen.getByRole('button', { name: 'Edit response' }));
    await user.type(screen.getByLabelText('Response'), '!');
    const save = screen.getByRole('button', { name: 'Save response' });
    save.focus();
    await user.keyboard('{Enter}');

    const pending = await screen.findByRole('button', { name: 'Saving…' });
    expect(pending).toBe(save);
    expect(pending).toHaveFocus();

    fail();
    expect(await screen.findByText('Try later')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Save response' })).toHaveFocus();
  });
});
