/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { RouterProvider } from '@tanstack/react-router';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ApiError,
  type Handler,
  renderWithAdminApi,
} from '../../../test/render-with-admin-api';
import { routerFor } from '../../../test/router-for';
import { CourseReviewScreen } from './course-review-screen';

const ID = '3f2b8c1e-5a47-4d0e-9b61-0c2d7e9a1f34';

const course = {
  courseId: ID,
  title: 'Physics',
  state: 'in_review',
  takenDown: false,
  instructorNames: ['Ada L.'],
  priceAmount: 1999,
  currency: 'USD',
  submittedAt: '2026-11-20T10:00:00.000Z',
  updatedAt: '2026-11-21T10:00:00.000Z',
  description: 'Motion and forces.',
  moduleCount: 2,
  lessonCount: 5,
  itemCount: 9,
  teachesCourse: false,
  history: [
    {
      eventId: 'e1',
      type: 'submitted',
      occurredAt: '2026-11-20T10:00:00.000Z',
      actorName: 'Ada L.',
      actorRole: 'instructor',
    },
  ],
};

const render = async (handlers: Record<string, Handler> = {}) => {
  const router = routerFor(
    '/courses/$courseId',
    { component: CourseReviewScreen, validateSearch: () => ({}) },
    `/courses/${ID}`,
  );
  await router.load();
  return renderWithAdminApi(<RouterProvider router={router} />, {
    handlers: { 'course.get': () => course, ...handlers },
    runtimeConfig: { portals: { StudentPortal: 'https://learn.example.com' } },
  });
};

describe('the course review screen', () => {
  it('shows the summary, the history and a link to open it as a learner', async () => {
    await render();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Physics' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Motion and forces.')).toBeInTheDocument();
    expect(screen.getByText('Ada L.', { selector: 'dd' })).toBeInTheDocument();
    expect(screen.getByText('$19.99')).toBeInTheDocument();
    expect(screen.getByText(/9 items/)).toBeInTheDocument();
    const history = screen.getByRole('list', { name: 'History' });
    expect(within(history).getByText(/Submitted/)).toBeInTheDocument();
    const link = screen.getByRole('link', { name: /Open as a learner/ });
    expect(link).toHaveAttribute(
      'href',
      `https://learn.example.com/learn/${ID}`,
    );
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('approves after a confirmation', async () => {
    const rendered = await render({
      'course.approve': () => ({ ...course, state: 'published' }),
    });

    await rendered.user.click(
      await screen.findByRole('button', { name: 'Approve' }),
    );
    const dialog = await screen.findByRole('dialog');
    await rendered.user.click(
      within(dialog).getByRole('button', { name: 'Approve course' }),
    );

    expect(await screen.findByText('Course approved.')).toBeInTheDocument();
    expect(
      rendered.calls.find((c) => c.path === 'course.approve')?.input,
    ).toEqual({ courseId: ID });
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it('shows a conflict in the dialog and refreshes the course', async () => {
    let gets = 0;
    const rendered = await render({
      'course.get': () => {
        gets += 1;
        return gets === 1 ? course : { ...course, state: 'draft' };
      },
      'course.approve': () => {
        throw new ApiError(
          'CONFLICT',
          'The course is no longer waiting for review',
        );
      },
    });

    await rendered.user.click(
      await screen.findByRole('button', { name: 'Approve' }),
    );
    const dialog = await screen.findByRole('dialog');
    await rendered.user.click(
      within(dialog).getByRole('button', { name: 'Approve course' }),
    );

    expect(
      await within(dialog).findByText(
        'The course is no longer waiting for review',
      ),
    ).toBeInTheDocument();
    expect(gets).toBe(2);
  });

  it('replaces the actions when the administrator teaches the course', async () => {
    await render({ 'course.get': () => ({ ...course, teachesCourse: true }) });

    expect(
      await screen.findByText(
        'You teach this course, so another administrator must review it.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });

  it.each(['Cancel', 'Escape'])(
    'returns focus to Approve when %s closes the dialog',
    async (how) => {
      const rendered = await render();
      const approve = await screen.findByRole('button', { name: 'Approve' });

      await rendered.user.click(approve);
      const dialog = await screen.findByRole('dialog');
      if (how === 'Cancel') {
        await rendered.user.click(
          within(dialog).getByRole('button', { name: 'Cancel' }),
        );
      } else {
        await rendered.user.keyboard('{Escape}');
      }

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await waitFor(() => expect(approve).toHaveFocus());
    },
  );

  it('offers no approval for a course that is not waiting', async () => {
    await render({
      'course.get': () => ({ ...course, state: 'published' }),
    });

    await screen.findByRole('heading', { level: 1, name: 'Physics' });
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull();
  });
});
