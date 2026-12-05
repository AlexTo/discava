/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ApiError,
  renderWithInstructorApi,
} from '../../../../../../test/render-with-instructor-api';
import { CourseReviewHistory } from './course-review-history';

const event = (eventId: string, type: string, extra = {}) => ({
  eventId,
  type,
  occurredAt: `2026-11-0${eventId}T10:00:00.000Z`,
  actorName: 'Grace Hopper',
  actorRole: 'admin',
  ...extra,
});

const render = (handler: () => unknown) =>
  renderWithInstructorApi(<CourseReviewHistory courseId="course-1" />, {
    handlers: { 'course.reviewHistory': handler },
  });

describe('CourseReviewHistory', () => {
  it('lists the events as the API gives them, newest first, with names and messages', async () => {
    const { calls } = render(() => ({
      history: [
        event('3', 'submitted', { actorName: 'Ada Lovelace' }),
        event('2', 'changes_requested', { message: 'Add a lesson' }),
        event('1', 'submitted', { actorName: 'Ada Lovelace' }),
      ],
    }));

    expect(
      await screen.findByRole('heading', { name: 'Review history' }),
    ).toBeInTheDocument();
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('Submitted for review by Ada Lovelace');
    expect(items[1]).toHaveTextContent('Changes requested by Grace Hopper');
    expect(items[1]).toHaveTextContent('Add a lesson');
    expect(calls).toEqual([
      { path: 'course.reviewHistory', input: { courseId: 'course-1' } },
    ]);
  });

  it('shows nothing for a course with no history', async () => {
    const { container, calls } = render(() => ({ history: [] }));

    await waitFor(() => expect(calls).toHaveLength(1));
    expect(container).toBeEmptyDOMElement();
  });

  it('says when the history could not be loaded', async () => {
    render(() => {
      throw new ApiError('INTERNAL_SERVER_ERROR', 'Boom');
    });

    expect(
      await screen.findByText("Couldn't load the review history"),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeVisible();
  });
});
