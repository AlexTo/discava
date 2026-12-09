/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  renderWithInstructorApi,
} from '../test/render-with-instructor-api';
import { CreateCourseDialog } from './create-course-dialog';

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', async (importOriginal) => {
  const { mockRouter } = await import('@discava/common-web-utils/testing');
  return mockRouter(importOriginal, {
    useNavigate: () => navigate,
  });
});

const renderDialog = (handlers = {}) =>
  renderWithInstructorApi(
    <CreateCourseDialog trigger={<button type="button">New course</button>} />,
    { handlers },
  );

describe('CreateCourseDialog', () => {
  it('Cancel closes the dialog and calls nothing', async () => {
    const { calls, user } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'New course' }));
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(calls).toEqual([]);
  });

  it('keeps Save enabled, and on submit with no title focuses the title and ties the error to it', async () => {
    const { calls, user } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'New course' }));
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Save' }));

    const title = screen.getByLabelText('Course title');
    expect(screen.getByText('Course title is required')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Save' })).toBeEnabled();
    await waitFor(() => expect(title).toHaveFocus());
    expect(title).toBeInvalid();
    expect(title).toHaveAccessibleDescription('Course title is required');
    expect(calls).toEqual([]);
  });

  it('counts the summary characters, out of 2000', async () => {
    const { user } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'New course' }));
    expect(screen.getByText('0 / 2000 characters')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Course summary'), 'Hello');
    expect(screen.getByText('5 / 2000 characters')).toBeInTheDocument();
  });

  it('counts the title characters, out of 200', async () => {
    const { user } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'New course' }));
    expect(screen.getByText('0 / 200 characters')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Course title'), 'Hello');
    expect(screen.getByText('5 / 200 characters')).toBeInTheDocument();
  });

  it('shows a plain-language message for a title over 200 characters and does not create the course', async () => {
    const { calls, user } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'New course' }));
    await user.click(screen.getByLabelText('Course title'));
    await user.paste('a'.repeat(201));

    const title = screen.getByLabelText('Course title');
    expect(
      screen.getByText('Keep the title under 200 characters'),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Too big/)).not.toBeInTheDocument();
    expect(screen.getByText('201 / 200 characters')).toBeInTheDocument();
    expect(title).toBeInvalid();
    expect(title).toHaveAccessibleDescription(
      'Keep the title under 200 characters',
    );

    await user.click(screen.getByRole('button', { name: 'Save' }));
    expect(calls).toEqual([]);
  });

  it('creates the course with the trimmed title and summary, closes, and navigates to the new course', async () => {
    const { calls, user } = renderDialog({
      'course.create': () => ({ courseId: 'course-42' }),
    });

    await user.click(screen.getByRole('button', { name: 'New course' }));
    await user.type(
      screen.getByLabelText('Course title'),
      '  Intro to DynamoDB  ',
    );
    await user.type(
      screen.getByLabelText('Course summary'),
      '  Learn the basics  ',
    );
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
    expect(calls).toEqual([
      {
        path: 'course.create',
        input: {
          title: 'Intro to DynamoDB',
          description: 'Learn the basics',
        },
      },
    ]);
    expect(navigate).toHaveBeenCalledWith({
      to: '/my-courses/$courseId',
      params: { courseId: 'course-42' },
    });
    // The new page takes focus, not the trigger.
    expect(document.activeElement).not.toBe(
      screen.getByRole('button', { name: 'New course' }),
    );
  });

  it('omits an empty summary', async () => {
    const { calls, user } = renderDialog({
      'course.create': () => ({ courseId: 'course-42' }),
    });

    await user.click(screen.getByRole('button', { name: 'New course' }));
    await user.type(screen.getByLabelText('Course title'), 'Intro');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    await waitFor(() =>
      expect(calls).toEqual([
        {
          path: 'course.create',
          input: { title: 'Intro', description: undefined },
        },
      ]),
    );
  });

  it('shows a refusal from the API inside the dialog, which stays open and does not navigate', async () => {
    const { user } = renderDialog({
      'course.create': () => {
        throw new ApiError('BAD_REQUEST', 'A course with this title exists');
      },
    });

    await user.click(screen.getByRole('button', { name: 'New course' }));
    await user.type(screen.getByLabelText('Course title'), 'Intro');
    await user.click(screen.getByRole('button', { name: 'Save' }));

    const dialog = screen.getByRole('dialog');
    await waitFor(() =>
      expect(dialog).toHaveTextContent("Couldn't create the course"),
    );
    expect(dialog).toHaveTextContent('A course with this title exists');
    expect(navigate).not.toHaveBeenCalled();
  });

  it('Cancel resets what was typed, and Escape asks before discarding it', async () => {
    const { user } = renderDialog();
    const open = () =>
      user.click(screen.getByRole('button', { name: 'New course' }));

    await open();
    await user.type(screen.getByLabelText('Course title'), 'Typed');
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    await open();
    expect(screen.getByLabelText('Course title')).toHaveValue('');

    await user.type(screen.getByLabelText('Course title'), 'Typed');
    await user.keyboard('{Escape}');
    expect(screen.getByText('Discard unsaved changes?')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Keep editing' }));
    expect(screen.getByLabelText('Course title')).toHaveValue('Typed');
  });

  it('closes at once on Escape when nothing was typed', async () => {
    const { user } = renderDialog();

    await user.click(screen.getByRole('button', { name: 'New course' }));
    await user.keyboard('{Escape}');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
