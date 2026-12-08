/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { act, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  renderWithInstructorApi,
} from '../../../../../../test/render-with-instructor-api';
import { CourseStatusActions } from './course-status-actions';

const COURSE_ID = 'course-1';
const course = (status: string) => ({
  courseId: COURSE_ID,
  title: 'Intro to DynamoDB',
  status,
  createdAt: '2024-01-01T00:00:00.000Z',
  updatedAt: '2024-01-01T00:00:00.000Z',
});

type State = 'draft' | 'in_review' | 'published' | 'taken_down' | 'archived';

const renderActions = (
  state: State | 'draft_review_required' | 'taken_down_review_off',
  handlers = {},
  submittedAt?: string,
) =>
  renderWithInstructorApi(
    <CourseStatusActions
      courseId={COURSE_ID}
      title="Intro to DynamoDB"
      review={{
        state:
          state === 'draft_review_required'
            ? 'draft'
            : state === 'taken_down_review_off'
              ? 'taken_down'
              : state,
        required: state === 'draft_review_required' || state === 'taken_down',
        submittedAt,
      }}
    />,
    { handlers },
  );

describe('CourseStatusActions', () => {
  it.each([
    ['draft', true, false, false],
    ['draft_review_required', false, true, false],
    ['in_review', false, false, false],
    ['published', false, false, false],
    ['taken_down', false, true, false],
    ['archived', false, false, true],
    ['taken_down_review_off', false, false, false],
  ] as const)(
    'for a %s course shows Publish: %s, Submit for review: %s, Restore: %s',
    (state, publish, submit, restore) => {
      renderActions(state);

      expect(screen.queryByRole('button', { name: 'Publish' }) !== null).toBe(
        publish,
      );
      expect(
        screen.queryByRole('button', { name: 'Submit for review' }) !== null,
      ).toBe(submit);
      expect(screen.queryByRole('button', { name: 'Restore' }) !== null).toBe(
        restore,
      );
    },
  );

  it('tells the instructor an administrator took the course down, with Submit for review and no Archive or Restore', () => {
    renderActions('taken_down');

    expect(
      screen.getByText(/An administrator took this course down/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Submit for review' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Restore' })).toBeNull();
    expect(screen.queryByRole('button', { name: /Archive/ })).toBeNull();
  });

  describe('with review not required', () => {
    it('offers Ask for it to be restored to a taken-down course, and no Submit for review', () => {
      renderActions('taken_down_review_off');

      expect(
        screen.getByRole('button', { name: 'Ask for it to be restored' }),
      ).toBeInTheDocument();
      expect(
        screen.queryByRole('button', { name: 'Submit for review' }),
      ).toBeNull();
      expect(screen.queryByRole('button', { name: 'Publish' })).toBeNull();
    });

    it('puts the course in the queue on confirm, with the submit action', async () => {
      const { calls, user } = renderActions('taken_down_review_off', {
        'course.submitForReview': () => ({}),
      });

      await user.click(
        screen.getByRole('button', { name: 'Ask for it to be restored' }),
      );
      await user.click(
        within(screen.getByRole('alertdialog')).getByRole('button', {
          name: 'Ask for it to be restored',
        }),
      );

      await waitFor(() =>
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
      );
      expect(calls).toEqual([
        { path: 'course.submitForReview', input: { courseId: COURSE_ID } },
      ]);
    });
  });

  it('says since when a course has been waiting for review', () => {
    renderActions('in_review', {}, '2026-11-20T10:00:00.000Z');

    expect(screen.getByText(/^Waiting for review since /)).toHaveTextContent(
      /2026/,
    );
  });

  describe('Withdraw from review', () => {
    it('is offered, with the date, to a course waiting for review', () => {
      renderActions('in_review', {}, '2026-11-20T10:00:00.000Z');

      expect(
        screen.getByRole('button', { name: 'Withdraw from review' }),
      ).toBeVisible();
    });

    it('withdraws nothing on Cancel', async () => {
      const { calls, user } = renderActions('in_review');

      await user.click(
        screen.getByRole('button', { name: 'Withdraw from review' }),
      );
      await user.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(calls).toEqual([]);
      expect(
        screen.getByRole('button', { name: 'Withdraw from review' }),
      ).toHaveFocus();
    });

    it('returns focus to the button when Escape closes the dialog', async () => {
      const { user } = renderActions('in_review');

      await user.click(
        screen.getByRole('button', { name: 'Withdraw from review' }),
      );
      await user.keyboard('{Escape}');

      await waitFor(() =>
        expect(
          screen.getByRole('button', { name: 'Withdraw from review' }),
        ).toHaveFocus(),
      );
    });

    it('withdraws on confirm, refreshes the course and its history, and focuses the actions', async () => {
      const { calls, queryClient, optionsProxy, user } = renderActions(
        'in_review',
        { 'course.withdrawFromReview': () => ({}) },
      );
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

      await user.click(
        screen.getByRole('button', { name: 'Withdraw from review' }),
      );
      await user.click(
        within(screen.getByRole('alertdialog')).getByRole('button', {
          name: 'Withdraw from review',
        }),
      );

      await waitFor(() =>
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
      );
      expect(calls).toEqual([
        { path: 'course.withdrawFromReview', input: { courseId: COURSE_ID } },
      ]);
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: optionsProxy.course.view.queryKey({ courseId: COURSE_ID }),
      });
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: optionsProxy.course.reviewHistory.queryKey({
          courseId: COURSE_ID,
        }),
      });
      await waitFor(() =>
        expect(document.getElementById('course-actions')).toHaveFocus(),
      );
    });

    it('keeps the refusal on screen when the refreshed course is no longer in review, and focuses the actions on close', async () => {
      let leaveReview: () => void = () => {};
      const Harness = () => {
        const [state, setState] = useState<State>('in_review');
        leaveReview = () => setState('draft');
        return (
          <CourseStatusActions
            courseId={COURSE_ID}
            title="Intro to DynamoDB"
            review={{ state, required: true }}
          />
        );
      };
      const { user } = renderWithInstructorApi(<Harness />, {
        handlers: {
          'course.withdrawFromReview': () => {
            // An administrator decided first: the refreshed course is a draft.
            act(() => leaveReview());
            throw new ApiError(
              'CONFLICT',
              'The course is no longer waiting for review',
            );
          },
        },
      });

      await user.click(
        screen.getByRole('button', { name: 'Withdraw from review' }),
      );
      await user.click(
        screen.getAllByRole('button', { name: 'Withdraw from review' }).at(-1)!,
      );

      const dialog = await screen.findByRole('alertdialog');
      await waitFor(() =>
        expect(dialog).toHaveTextContent(
          'The course is no longer waiting for review',
        ),
      );
      expect(
        screen.getByRole('button', { name: 'Submit for review', hidden: true }),
      ).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Cancel' }));
      await waitFor(() =>
        expect(document.getElementById('course-actions')).toHaveFocus(),
      );
    });

    it('shows a refusal inside the dialog, which stays open', async () => {
      const { user } = renderActions('in_review', {
        'course.withdrawFromReview': () => {
          throw new ApiError(
            'CONFLICT',
            'The course is no longer waiting for review',
          );
        },
      });

      await user.click(
        screen.getByRole('button', { name: 'Withdraw from review' }),
      );
      await user.click(
        screen.getAllByRole('button', { name: 'Withdraw from review' }).at(-1)!,
      );

      const dialog = screen.getByRole('alertdialog');
      await waitFor(() =>
        expect(dialog).toHaveTextContent("Couldn't withdraw the course"),
      );
      expect(dialog).toHaveTextContent(
        'The course is no longer waiting for review',
      );
    });
  });

  describe('Submit for review', () => {
    it('explains the review, and Cancel submits nothing', async () => {
      const { calls, user } = renderActions('draft_review_required');

      await user.click(
        screen.getByRole('button', { name: 'Submit for review' }),
      );
      expect(screen.getByRole('alertdialog')).toHaveTextContent(
        'An administrator checks your course before learners can see it. You can keep editing while you wait. The course needs at least one visible content item before it can be submitted.',
      );
      await user.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(calls).toEqual([]);
    });

    it('submits on confirm, closes, and refreshes the course view', async () => {
      const { calls, queryClient, optionsProxy, user } = renderActions(
        'draft_review_required',
        { 'course.submitForReview': () => ({}) },
      );
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

      await user.click(
        screen.getByRole('button', { name: 'Submit for review' }),
      );
      await user.click(
        within(screen.getByRole('alertdialog')).getByRole('button', {
          name: 'Submit for review',
        }),
      );

      await waitFor(() =>
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
      );
      expect(calls).toEqual([
        { path: 'course.submitForReview', input: { courseId: COURSE_ID } },
      ]);
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: optionsProxy.course.view.queryKey({ courseId: COURSE_ID }),
      });
    });

    it("hands focus to the course's heading once submitted, as the trigger goes", async () => {
      const heading = document.createElement('h1');
      heading.tabIndex = -1;
      document.body.append(heading);
      const { user } = renderActions('draft_review_required', {
        'course.submitForReview': () => ({}),
      });

      await user.click(
        screen.getByRole('button', { name: 'Submit for review' }),
      );
      await user.click(
        within(screen.getByRole('alertdialog')).getByRole('button', {
          name: 'Submit for review',
        }),
      );

      await waitFor(() => expect(heading).toHaveFocus());
      heading.remove();
    });

    it('shows a refusal inside the dialog, which stays open', async () => {
      const { user } = renderActions('draft_review_required', {
        'course.submitForReview': () => {
          throw new ApiError('PRECONDITION_FAILED', 'Add a lesson first');
        },
      });

      await user.click(
        screen.getByRole('button', { name: 'Submit for review' }),
      );
      await user.click(
        screen.getAllByRole('button', { name: 'Submit for review' }).at(-1)!,
      );

      const dialog = screen.getByRole('alertdialog');
      await waitFor(() =>
        expect(dialog).toHaveTextContent("Couldn't submit the course"),
      );
      expect(dialog).toHaveTextContent('Add a lesson first');
    });
  });

  describe('Publish', () => {
    it('explains what publishing means, and Cancel publishes nothing', async () => {
      const { calls, user } = renderActions('draft');

      await user.click(screen.getByRole('button', { name: 'Publish' }));
      expect(screen.getByRole('alertdialog')).toHaveTextContent(
        'Students will be able to see "Intro to DynamoDB"',
      );
      await user.click(screen.getByRole('button', { name: 'Cancel' }));

      expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument();
      expect(calls).toEqual([]);
    });

    it('publishes the course on confirm, closes, and refreshes the course view', async () => {
      const { calls, queryClient, optionsProxy, user } = renderActions(
        'draft',
        { 'course.publish': () => course('published') },
      );
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

      await user.click(screen.getByRole('button', { name: 'Publish' }));
      await user.click(
        within(screen.getByRole('alertdialog')).getByRole('button', {
          name: 'Publish',
        }),
      );

      await waitFor(() =>
        expect(screen.queryByRole('alertdialog')).not.toBeInTheDocument(),
      );
      expect(calls).toEqual([
        { path: 'course.publish', input: { courseId: COURSE_ID } },
      ]);
      expect(invalidate).toHaveBeenCalledWith({
        queryKey: optionsProxy.course.view.queryKey({ courseId: COURSE_ID }),
      });
    });

    it('shows a refusal from the API inside the dialog, which stays open', async () => {
      const { user } = renderActions('draft', {
        'course.publish': () => {
          throw new ApiError(
            'PRECONDITION_FAILED',
            'Add at least one visible content item before publishing the course',
          );
        },
      });

      await user.click(screen.getByRole('button', { name: 'Publish' }));
      await user.click(
        screen.getAllByRole('button', { name: 'Publish' }).at(-1)!,
      );

      const dialog = screen.getByRole('alertdialog');
      await waitFor(() =>
        expect(dialog).toHaveTextContent("Couldn't publish the course"),
      );
      expect(dialog).toHaveTextContent(
        'Add at least one visible content item before publishing the course',
      );
    });
  });

  describe('Restore', () => {
    it('restores the course and refreshes the course view', async () => {
      const { calls, queryClient, optionsProxy, user } = renderActions(
        'archived',
        { 'course.restore': () => course('published') },
      );
      const invalidate = vi.spyOn(queryClient, 'invalidateQueries');

      await user.click(screen.getByRole('button', { name: 'Restore' }));

      await waitFor(() =>
        expect(calls).toEqual([
          { path: 'course.restore', input: { courseId: COURSE_ID } },
        ]),
      );
      await waitFor(() =>
        expect(invalidate).toHaveBeenCalledWith({
          queryKey: optionsProxy.course.view.queryKey({ courseId: COURSE_ID }),
        }),
      );
    });

    it('shows the error when restoring fails', async () => {
      const { user } = renderActions('archived', {
        'course.restore': () => {
          throw new ApiError(
            'CONFLICT',
            'The course was modified by another request; please retry',
          );
        },
      });

      await user.click(screen.getByRole('button', { name: 'Restore' }));

      expect(
        await screen.findByText("Couldn't restore the course"),
      ).toBeInTheDocument();
      expect(
        screen.getByText(
          'The course was modified by another request; please retry',
        ),
      ).toBeInTheDocument();
    });
  });
});
