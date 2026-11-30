/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { groupBy, type Violation, violation } from './common.js';
import type { TableSnapshot } from './snapshot.js';

// The review state a course is in is two attributes (`submittedForReviewAt`
// and `takedown`) beside its status, with a queue entry for every waiting
// course and an event for every step. Only helpers/course-review.ts writes
// them, in one transaction; these checks hold it to that.

// Every course with `submittedForReviewAt` has exactly one queue entry with
// the same timestamp, and every queue entry belongs to such a course.
export const checkCourseReviewQueueMatchesCourse = (
  snapshot: TableSnapshot,
): Violation[] => {
  const name = 'course-review-queue-matches-course';
  const entries = groupBy(
    snapshot.courseReviewQueueEntries,
    ({ courseId }) => courseId,
  );
  const courses = new Map(
    snapshot.courses.map((course) => [course.courseId, course]),
  );
  const fromCourses = snapshot.courses.flatMap(
    ({ courseId, submittedForReviewAt }) => {
      const own = entries.get(courseId) ?? [];
      if (!submittedForReviewAt) {
        return [];
      }
      if (own.length === 0) {
        return [
          violation(name, { courseId }, 'waiting, but has no queue entry'),
        ];
      }
      if (own.length > 1 || own[0].submittedAt !== submittedForReviewAt) {
        return [
          violation(
            name,
            { courseId },
            `submitted at ${submittedForReviewAt}, but its queue entries say ${own.map((e) => e.submittedAt).join(', ')}`,
          ),
        ];
      }
      return [];
    },
  );
  const orphans = snapshot.courseReviewQueueEntries
    .filter(
      ({ courseId }) =>
        courses.get(courseId)?.submittedForReviewAt === undefined,
    )
    .map(({ courseId, submittedAt }) =>
      violation(
        name,
        { courseId, submittedAt },
        'a queue entry exists, but the course is not waiting for review',
      ),
    );
  return [...fromCourses, ...orphans];
};

// Where each review attribute may be: waiting only on a draft or a taken-down
// archived course, a takedown only on an archived course with a prior status
// of published or archived, and a waiting draft never published.
export const checkCourseReviewStateValid = (
  snapshot: TableSnapshot,
): Violation[] => {
  const name = 'course-review-state-valid';
  return snapshot.courses.flatMap(
    ({ courseId, status, submittedForReviewAt, takedown, publishedAt }) => {
      const problems: string[] = [];
      if (
        submittedForReviewAt &&
        !(status === 'draft' || (status === 'archived' && takedown))
      ) {
        problems.push(
          `waiting for review, but ${status}${status === 'archived' ? ' and not taken down' : ''}`,
        );
      }
      if (takedown && status !== 'archived') {
        problems.push(`taken down, but ${status}`);
      }
      if (
        takedown &&
        takedown.priorStatus !== 'published' &&
        takedown.priorStatus !== 'archived'
      ) {
        problems.push(`taken down from ${String(takedown.priorStatus)}`);
      }
      if (submittedForReviewAt && !takedown && publishedAt) {
        problems.push('waiting for its first review, but publishedAt is set');
      }
      return problems.map((problem) => violation(name, { courseId }, problem));
    },
  );
};

const PUBLISHING = ['approved', 'restored', 'published'];
const LIFTING = ['approved', 'restored'];

const position = (e: { occurredAt: string; eventId: string }) =>
  `${e.occurredAt}#${e.eventId}`;

// Every published course was published through a recorded step: it has an
// `approved`, `restored` or `published` event, and its latest takedown, if
// any, is followed by an approval or a restore (a restore of a course taken
// down from archived counts, so the instructor's later restore from archive,
// which writes no event, keeps this true).
export const checkCoursePublishedHasApproval = (
  snapshot: TableSnapshot,
): Violation[] => {
  const name = 'course-published-has-approval';
  const events = groupBy(
    snapshot.courseReviewEvents,
    ({ courseId }) => courseId,
  );
  return snapshot.courses.flatMap(({ courseId, status }) => {
    if (status !== 'published') {
      return [];
    }
    const own = events.get(courseId) ?? [];
    if (!own.some(({ type }) => PUBLISHING.includes(type))) {
      return [
        violation(
          name,
          { courseId },
          'published, but no approved, restored or published event',
        ),
      ];
    }
    const lastTakedown = own
      .filter(({ type }) => type === 'taken_down')
      .map(position)
      .sort()
      .at(-1);
    if (
      lastTakedown &&
      !own.some((e) => LIFTING.includes(e.type) && position(e) > lastTakedown)
    ) {
      return [
        violation(
          name,
          { courseId },
          'published, but its latest takedown was never lifted by an approval or restore',
        ),
      ];
    }
    return [];
  });
};

const ACTORS: Record<string, string[]> = {
  approved: ['admin'],
  changes_requested: ['admin'],
  taken_down: ['admin'],
  restored: ['admin'],
  submitted: ['instructor'],
  withdrawn: ['instructor'],
  // A direct publish, or a backfilled or seeded course.
  published: ['instructor', 'system'],
};

// Who may write each kind of event: decisions are an administrator's,
// submissions and withdrawals an instructor's, a `published` event either
// an instructor's or the system's.
export const checkCourseReviewEventActor = (
  snapshot: TableSnapshot,
): Violation[] => {
  const name = 'course-review-event-actor';
  return snapshot.courseReviewEvents
    .filter(({ type, actorRole }) => !ACTORS[type]?.includes(actorRole))
    .map(({ courseId, eventId, type, actorRole }) =>
      violation(
        name,
        { courseId, eventId },
        `a ${type} event written by ${actorRole}`,
      ),
    );
};

export const COURSE_REVIEW_CHECKS = [
  {
    name: 'course-review-queue-matches-course',
    check: checkCourseReviewQueueMatchesCourse,
  },
  { name: 'course-review-state-valid', check: checkCourseReviewStateValid },
  {
    name: 'course-published-has-approval',
    check: checkCoursePublishedHasApproval,
  },
  { name: 'course-review-event-actor', check: checkCourseReviewEventActor },
] as const;
