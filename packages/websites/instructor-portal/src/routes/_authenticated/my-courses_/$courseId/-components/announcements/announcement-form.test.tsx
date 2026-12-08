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
import { AnnouncementForm } from './announcement-form';

const COURSE_ID = 'course-1';

const body = JSON.stringify({
  type: 'doc',
  content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Hello' }] }],
});

const posted = { announcementId: 'x', title: 'Welcome', body };

const typeAnnouncement = async (user: { type: Function }) => {
  await user.type(screen.getByLabelText('Title'), 'Welcome');
  await user.type(screen.getByLabelText('Announcement text'), 'Hello');
};

describe('AnnouncementForm', () => {
  it('keeps Post enabled, and counts the title', async () => {
    const { user } = renderWithInstructorApi(
      <AnnouncementForm courseId={COURSE_ID} />,
    );
    expect(
      screen.getByRole('button', { name: 'Post announcement' }),
    ).toBeEnabled();
    expect(
      screen.getByText(
        'Posting notifies the students enrolled in this course.',
      ),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText('Title'), 'Welcome');
    expect(screen.getByText('7/120')).toBeInTheDocument();
  });

  it('on submit with no title focuses the title and ties the error to it', async () => {
    const { calls, user } = renderWithInstructorApi(
      <AnnouncementForm courseId={COURSE_ID} />,
    );
    await user.click(screen.getByRole('button', { name: 'Post announcement' }));

    const title = screen.getByLabelText('Title');
    expect(screen.getByText('Title is required')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Post announcement' }),
    ).toBeEnabled();
    await waitFor(() => expect(title).toHaveFocus());
    expect(title).toBeInvalid();
    expect(title).toHaveAccessibleDescription('Title is required');
    expect(calls).toEqual([]);
  });

  it('on submit with a title but no text focuses the editor and ties the error to it', async () => {
    const { calls, user } = renderWithInstructorApi(
      <AnnouncementForm courseId={COURSE_ID} />,
    );
    await user.type(screen.getByLabelText('Title'), 'Welcome');
    await user.click(screen.getByRole('button', { name: 'Post announcement' }));

    const editor = screen.getByLabelText('Announcement text');
    expect(
      screen.getByText('Announcement text is required'),
    ).toBeInTheDocument();
    await waitFor(() => expect(editor).toHaveFocus());
    expect(editor).toBeInvalid();
    expect(editor).toHaveAccessibleDescription('Announcement text is required');
    expect(screen.getByLabelText('Title')).not.toBeInvalid();
    expect(calls).toEqual([]);
  });

  it('treats text that was typed then deleted as missing, with no request', async () => {
    const { calls, user } = renderWithInstructorApi(
      <AnnouncementForm courseId={COURSE_ID} />,
    );
    await user.type(screen.getByLabelText('Title'), 'Welcome');
    const editor = screen.getByLabelText('Announcement text');
    await user.type(editor, 'Hello');
    await user.type(editor, '{Backspace>5/}');
    await user.click(screen.getByRole('button', { name: 'Post announcement' }));

    expect(
      screen.getByText('Announcement text is required'),
    ).toBeInTheDocument();
    await waitFor(() => expect(editor).toHaveFocus());
    expect(editor).toBeInvalid();
    expect(calls).toEqual([]);
  });

  it('posts with a UUID v7, refreshes the list and starts a new post with a new id', async () => {
    const { calls, queryClient, user } = renderWithInstructorApi(
      <AnnouncementForm courseId={COURSE_ID} />,
      { handlers: { 'announcement.create': () => posted } },
    );
    const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

    await typeAnnouncement(user);
    await user.click(screen.getByRole('button', { name: 'Post announcement' }));
    await waitFor(() => expect(invalidate).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByLabelText('Title')).toHaveValue(''));

    await typeAnnouncement(user);
    await user.click(screen.getByRole('button', { name: 'Post announcement' }));
    await waitFor(() => expect(calls).toHaveLength(2));

    const [first, second] = calls.map(
      (call) => (call.input as { announcementId: string }).announcementId,
    );
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-/);
    expect(second).not.toBe(first);
    expect(calls[0]?.input).toMatchObject({
      courseId: COURSE_ID,
      title: 'Welcome',
    });
  });

  it('mints the id when posting, so a form open for over 10 minutes still posts with a fresh one', async () => {
    // uuid v7 never goes backwards within a process, so the fake clock has to
    // start ahead of the real one or an earlier test's id would outrun it.
    const opened = Date.now() + 60 * 60_000;
    vi.useFakeTimers({ toFake: ['Date'], now: new Date(opened) });
    try {
      const { calls, user } = renderWithInstructorApi(
        <AnnouncementForm courseId={COURSE_ID} />,
        { handlers: { 'announcement.create': () => posted } },
      );
      await typeAnnouncement(user);
      const postedAt = opened + 11 * 60_000;
      vi.setSystemTime(new Date(postedAt));
      await user.click(
        screen.getByRole('button', { name: 'Post announcement' }),
      );
      await waitFor(() => expect(calls).toHaveLength(1));

      const id = (calls[0]?.input as { announcementId: string }).announcementId;
      const minted = Number.parseInt(id.replace(/-/g, '').slice(0, 12), 16);
      expect(minted).toBe(postedAt);
    } finally {
      vi.useRealTimers();
    }
  });

  it('mints a new id when the API refuses the old one for its age', async () => {
    let attempt = 0;
    const { calls, user } = renderWithInstructorApi(
      <AnnouncementForm courseId={COURSE_ID} />,
      {
        handlers: {
          'announcement.create': () => {
            attempt += 1;
            if (attempt === 1) {
              throw new ApiError(
                'BAD_REQUEST',
                'announcementId must have been created within the last 10 minutes',
              );
            }
            return posted;
          },
        },
      },
    );

    await typeAnnouncement(user);
    await user.click(screen.getByRole('button', { name: 'Post announcement' }));
    await screen.findByText(/within the last 10 minutes/);
    await user.click(screen.getByRole('button', { name: 'Post announcement' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(
      (calls[1]?.input as { announcementId: string }).announcementId,
    ).not.toBe((calls[0]?.input as { announcementId: string }).announcementId);
  });

  it('keeps Post focusable while posting', async () => {
    const { user } = renderWithInstructorApi(
      <AnnouncementForm courseId={COURSE_ID} />,
      { handlers: { 'announcement.create': () => new Promise(() => {}) } },
    );

    await typeAnnouncement(user);
    const post = screen.getByRole('button', { name: 'Post announcement' });
    await user.click(post);

    await waitFor(() => expect(post).toHaveTextContent('Posting…'));
    expect(post).not.toBeDisabled();
    expect(post).toHaveAttribute('aria-disabled', 'true');
    expect(post).toHaveFocus();
  });

  it('keeps what was typed and the same id when a post fails, so a retry is the same post', async () => {
    let attempt = 0;
    const { calls, user } = renderWithInstructorApi(
      <AnnouncementForm courseId={COURSE_ID} />,
      {
        handlers: {
          'announcement.create': () => {
            attempt += 1;
            if (attempt === 1) {
              throw new ApiError('INTERNAL_SERVER_ERROR', 'Try later');
            }
            return posted;
          },
        },
      },
    );

    await typeAnnouncement(user);
    await user.click(screen.getByRole('button', { name: 'Post announcement' }));
    expect(
      await screen.findByText(
        'Something went wrong on our side. Try again in a moment.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Title')).toHaveValue('Welcome');

    await user.click(screen.getByRole('button', { name: 'Post announcement' }));
    await waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]?.input).toEqual(calls[0]?.input);
  });

  describe('editing', () => {
    const announcement = {
      announcementId: 'a1',
      title: 'Welcome',
      body,
      version: 3,
    };

    it('is prefilled and sends the version it read', async () => {
      const onDone = vi.fn();
      const { calls, user } = renderWithInstructorApi(
        <AnnouncementForm
          courseId={COURSE_ID}
          announcement={announcement}
          onDone={onDone}
        />,
        { handlers: { 'announcement.update': () => ({}) } },
      );
      expect(screen.getByLabelText('Title')).toHaveValue('Welcome');
      await user.type(screen.getByLabelText('Title'), '!');
      await user.click(screen.getByRole('button', { name: 'Save changes' }));

      await waitFor(() => expect(onDone).toHaveBeenCalled());
      expect(calls[0]).toMatchObject({
        path: 'announcement.update',
        input: {
          courseId: COURSE_ID,
          announcementId: 'a1',
          version: 3,
          title: 'Welcome!',
        },
      });
    });

    it('shows the conflict message with a Reload that refetches the list', async () => {
      const onDone = vi.fn();
      const { queryClient, user } = renderWithInstructorApi(
        <AnnouncementForm
          courseId={COURSE_ID}
          announcement={announcement}
          onDone={onDone}
        />,
        {
          handlers: {
            'announcement.update': () => {
              throw new ApiError(
                'CONFLICT',
                'This announcement changed. Reload to see the latest text.',
              );
            },
          },
        },
      );
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

      await user.click(screen.getByRole('button', { name: 'Save changes' }));
      expect(
        await screen.findByText(
          'This announcement changed. Reload to see the latest text.',
        ),
      ).toBeInTheDocument();
      expect(onDone).not.toHaveBeenCalled();

      await user.click(screen.getByRole('button', { name: 'Reload' }));
      await waitFor(() => expect(onDone).toHaveBeenCalled());
      expect(invalidate).toHaveBeenCalled();
    });
  });

  it('has no arrow icons in its buttons', () => {
    renderWithInstructorApi(<AnnouncementForm courseId={COURSE_ID} />);
    expect(
      screen
        .getByRole('button', { name: 'Post announcement' })
        .querySelector('svg'),
    ).toBeNull();
  });

  it('has a status region before posting, then announces and refocuses the title', async () => {
    const { user } = renderWithInstructorApi(
      <AnnouncementForm courseId={COURSE_ID} />,
      { handlers: { 'announcement.create': () => posted } },
    );
    expect(screen.getByRole('status')).toHaveTextContent('');
    await typeAnnouncement(user);
    await user.click(screen.getByRole('button', { name: 'Post announcement' }));
    await waitFor(() =>
      expect(screen.getByRole('status')).toHaveTextContent(
        'Announcement posted',
      ),
    );
    expect(document.activeElement).toBe(screen.getByLabelText('Title'));
  });
});
