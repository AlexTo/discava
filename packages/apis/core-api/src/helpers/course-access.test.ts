/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import {
  isReviewableState,
  requireLearnerOrReviewer,
} from './course-access.js';

const admin = { sub: 'a1', groups: ['admin'] };
const student = { sub: 's1', groups: ['student'] };
const active = { status: 'active' } as never;
const dropped = { status: 'dropped' } as never;

const states = {
  draft: { status: 'draft' },
  in_review: { status: 'draft', submittedForReviewAt: '2026-01-01' },
  published: { status: 'published' },
  taken_down: { status: 'draft', takedown: { reason: 'x' } },
  archived: { status: 'archived' },
} as const;

describe('requireLearnerOrReviewer', () => {
  it.each(Object.entries(states))(
    'an enrolled user is a learner in a %s course',
    (_state, course) => {
      expect(requireLearnerOrReviewer(course as never, active, student)).toBe(
        'learner',
      );
    },
  );

  it.each(Object.entries(states))(
    'an enrolled administrator is a learner in a %s course',
    (_state, course) => {
      expect(requireLearnerOrReviewer(course as never, active, admin)).toBe(
        'learner',
      );
    },
  );

  it.each(['in_review', 'published', 'taken_down', 'archived'] as const)(
    'an administrator who is not enrolled is a reviewer of a %s course',
    (state) => {
      expect(
        requireLearnerOrReviewer(states[state] as never, null, admin),
      ).toBe('reviewer');
    },
  );

  it('an administrator whose enrolment was dropped is a reviewer', () => {
    expect(
      requireLearnerOrReviewer(states.published as never, dropped, admin),
    ).toBe('reviewer');
  });

  it('an administrator who is not enrolled gets NOT_FOUND for a draft', () => {
    expect(() =>
      requireLearnerOrReviewer(states.draft as never, null, admin),
    ).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
  });

  it('anyone else who is not enrolled gets FORBIDDEN for a published course', () => {
    expect(() =>
      requireLearnerOrReviewer(states.published as never, null, student),
    ).toThrowError(
      expect.objectContaining({
        code: 'FORBIDDEN',
        message: 'Enrol in the course to view it',
      }),
    );
  });

  it.each(['draft', 'in_review', 'taken_down', 'archived'] as const)(
    'anyone else who is not enrolled gets NOT_FOUND for a %s course',
    (state) => {
      expect(() =>
        requireLearnerOrReviewer(states[state] as never, null, student),
      ).toThrowError(expect.objectContaining({ code: 'NOT_FOUND' }));
    },
  );

  it('isReviewableState is every state but draft', () => {
    expect(
      (
        ['draft', 'in_review', 'published', 'taken_down', 'archived'] as const
      ).filter(isReviewableState),
    ).toEqual(['in_review', 'published', 'taken_down', 'archived']);
  });
});
