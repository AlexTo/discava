/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { CoreTable } from '@discava/core-table';
import { describe, expect, it, vi } from 'vitest';
import { reviewSummary } from './course-view.js';

vi.mock('@discava/common-server-utils/course-review-settings', () => ({
  readCourseReviewSettings: () => ({ required: true }),
}));

const event = (
  type: string,
  occurredAt: string,
  extra: Record<string, unknown> = {},
) => ({ type, occurredAt, actorName: 'Ada Admin', ...extra });

const summaryFor = (
  events: ReturnType<typeof event>[],
  course: {
    status: 'draft' | 'published';
    submittedForReviewAt?: string;
    takedown?: Record<string, never>;
  },
) => {
  const coreTable = {
    entities: {
      courseReviewEvent: {
        query: { primary: () => ({ go: async () => ({ data: events }) }) },
      },
    },
  } as unknown as CoreTable;
  return reviewSummary(coreTable, { courseId: 'c1', ...course } as never);
};

describe('reviewSummary', () => {
  it('shows the requested changes while the course is back with the instructor', async () => {
    const summary = await summaryFor(
      [
        event('submitted', '2026-12-07T01:00:00.000Z'),
        event('changes_requested', '2026-12-07T02:00:00.000Z', {
          message: 'Fix lesson 1',
        }),
      ],
      { status: 'draft' },
    );
    expect(summary.latestDecision).toMatchObject({
      type: 'changes_requested',
      message: 'Fix lesson 1',
    });
  });

  it('drops the requested changes once the instructor resubmits, and after they withdraw', async () => {
    const events = [
      event('submitted', '2026-12-07T01:00:00.000Z'),
      event('changes_requested', '2026-12-07T02:00:00.000Z', {
        message: 'Fix lesson 1',
      }),
      event('submitted', '2026-12-07T03:00:00.000Z'),
    ];
    const inReview = await summaryFor(events, {
      status: 'draft',
      submittedForReviewAt: '2026-12-07T03:00:00.000Z',
    });
    expect(inReview.latestDecision).toBeUndefined();

    const withdrawn = await summaryFor(
      [...events, event('withdrawn', '2026-12-07T04:00:00.000Z')],
      { status: 'draft' },
    );
    expect(withdrawn.state).toBe('draft');
    expect(withdrawn.latestDecision).toBeUndefined();
  });

  it('keeps a takedown after the course is resubmitted and withdrawn', async () => {
    const summary = await summaryFor(
      [
        event('approved', '2026-12-07T01:00:00.000Z'),
        event('taken_down', '2026-12-07T02:00:00.000Z', { message: 'Policy' }),
        event('submitted', '2026-12-07T03:00:00.000Z'),
        event('withdrawn', '2026-12-07T04:00:00.000Z'),
      ],
      { status: 'draft', takedown: {} },
    );
    expect(summary.state).toBe('taken_down');
    expect(summary.latestDecision).toMatchObject({
      type: 'taken_down',
      message: 'Policy',
    });
  });
});
