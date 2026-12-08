/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { checkTableInvariants as checkAllInvariants } from './index.js';
import type { TableSnapshot } from './snapshot.js';
import { consistentTable, T } from './test-fixture.js';

const NAMES = [
  'course-review-queue-matches-course',
  'course-review-state-valid',
  'course-published-has-approval',
  'course-review-event-actor',
];
const AT = '2026-02-01T00:00:00.000Z';
const LATER = '2026-02-02T00:00:00.000Z';
const takedown = {
  at: AT,
  byUserId: 'admin-1',
  byName: 'Ada',
  reason: 'Copied',
  priorStatus: 'published' as const,
};

const violations = (table: TableSnapshot, rule: string) =>
  checkAllInvariants(table).filter(({ invariant }) => invariant === rule);

const event = (
  type: TableSnapshot['courseReviewEvents'][number]['type'],
  actorRole: TableSnapshot['courseReviewEvents'][number]['actorRole'],
  occurredAt: string,
  eventId = `id-${type}-${occurredAt}`,
): TableSnapshot['courseReviewEvents'][number] => ({
  courseId: 'c1',
  eventId,
  occurredAt,
  type,
  actorId: 'someone',
  actorRole,
});

let table: TableSnapshot;
beforeEach(() => {
  table = consistentTable();
});

it('finds nothing wrong with the consistent table', () => {
  for (const rule of NAMES) {
    expect(violations(table, rule)).toEqual([]);
  }
});

describe('course-review-queue-matches-course', () => {
  const RULE = 'course-review-queue-matches-course';
  const waiting = () => {
    table.courses[0] = {
      ...table.courses[0],
      status: 'draft',
      publishedAt: undefined,
      submittedForReviewAt: AT,
    };
    table.courseReviewQueueEntries = [
      { courseId: 'c1', submittedAt: AT, takenDown: false },
    ];
  };

  it('accepts a waiting course with its entry', () => {
    waiting();
    expect(violations(table, RULE)).toEqual([]);
  });

  it('reports a waiting course with no entry', () => {
    waiting();
    table.courseReviewQueueEntries = [];
    expect(violations(table, RULE)).toMatchObject([
      { record: { courseId: 'c1' } },
    ]);
  });

  it('reports an entry with another timestamp', () => {
    waiting();
    table.courseReviewQueueEntries[0].submittedAt = LATER;
    expect(violations(table, RULE)).toHaveLength(1);
  });

  it('reports two entries for one course', () => {
    waiting();
    table.courseReviewQueueEntries.push({
      courseId: 'c1',
      submittedAt: LATER,
      takenDown: false,
    });
    expect(violations(table, RULE).length).toBeGreaterThan(0);
  });

  it('reports an entry for a course that is not waiting', () => {
    table.courseReviewQueueEntries = [
      { courseId: 'c1', submittedAt: AT, takenDown: false },
    ];
    expect(violations(table, RULE)).toMatchObject([
      { record: { courseId: 'c1' } },
    ]);
  });

  it('reports an entry whose course is gone', () => {
    table.courseReviewQueueEntries = [
      { courseId: 'gone', submittedAt: AT, takenDown: false },
    ];
    expect(violations(table, RULE)).toMatchObject([
      { record: { courseId: 'gone' } },
    ]);
  });
});

describe('course-review-state-valid', () => {
  const RULE = 'course-review-state-valid';
  const set = (over: Partial<TableSnapshot['courses'][number]>) => {
    table.courses[0] = { ...table.courses[0], ...over };
  };

  it.each([
    [
      'a waiting draft',
      { status: 'draft', publishedAt: undefined, submittedForReviewAt: AT },
    ],
    ['a taken-down course', { status: 'archived', takedown }],
    [
      'a resubmitted taken-down course',
      { status: 'archived', takedown, submittedForReviewAt: AT },
    ],
    [
      'a course taken down from archived',
      {
        status: 'archived',
        takedown: { ...takedown, priorStatus: 'archived' as const },
      },
    ],
  ] as const)('accepts %s', (_, over) => {
    set(over);
    expect(violations(table, RULE)).toEqual([]);
  });

  it('reports a waiting published course', () => {
    set({ submittedForReviewAt: AT });
    expect(violations(table, RULE).length).toBeGreaterThan(0);
  });

  it('reports a waiting archived course that was not taken down', () => {
    set({ status: 'archived', submittedForReviewAt: AT });
    expect(violations(table, RULE).length).toBeGreaterThan(0);
  });

  it('reports a takedown on a published or draft course', () => {
    set({ takedown });
    expect(violations(table, RULE)).toHaveLength(1);
    set({ status: 'draft', publishedAt: undefined, takedown });
    expect(violations(table, RULE)).toHaveLength(1);
  });

  it('reports a takedown with another prior status', () => {
    set({
      status: 'archived',
      takedown: { ...takedown, priorStatus: 'draft' as never },
    });
    expect(violations(table, RULE)).toHaveLength(1);
  });

  it('reports a waiting draft that has a publishedAt', () => {
    set({ status: 'draft', submittedForReviewAt: AT });
    expect(violations(table, RULE)).toHaveLength(1);
  });
});

describe('course-published-has-approval', () => {
  const RULE = 'course-published-has-approval';

  it.each(['approved', 'restored', 'published'] as const)(
    'accepts a %s event',
    (type) => {
      table.courseReviewEvents = [
        event(type, type === 'published' ? 'system' : 'admin', T),
      ];
      expect(violations(table, RULE)).toEqual([]);
    },
  );

  // FR-024: no invariant reads the stage setting, so switching review on
  // leaves a course published directly while it was off published.
  it('accepts a course an instructor published directly while review was off', () => {
    table.courseReviewEvents = [event('published', 'instructor', T)];
    for (const rule of NAMES) {
      expect(violations(table, rule)).toEqual([]);
    }
  });

  it('reports a published course with no event', () => {
    table.courseReviewEvents = [];
    expect(violations(table, RULE)).toMatchObject([
      { record: { courseId: 'c1' } },
    ]);
  });

  it('reports a published course whose only events are not publishing ones', () => {
    table.courseReviewEvents = [event('submitted', 'instructor', T)];
    expect(violations(table, RULE)).toHaveLength(1);
  });

  it('reports a takedown no approval or restore followed', () => {
    table.courseReviewEvents = [
      event('published', 'instructor', T),
      event('taken_down', 'admin', AT),
    ];
    expect(violations(table, RULE)).toHaveLength(1);
  });

  it.each(['approved', 'restored'] as const)(
    'accepts a takedown followed by %s',
    (type) => {
      table.courseReviewEvents = [
        event('published', 'instructor', T),
        event('taken_down', 'admin', AT),
        event(type, 'admin', LATER),
      ];
      expect(violations(table, RULE)).toEqual([]);
    },
  );

  it('reports a second takedown after the restore', () => {
    table.courseReviewEvents = [
      event('published', 'instructor', T),
      event('taken_down', 'admin', AT),
      event('restored', 'admin', LATER),
      event('taken_down', 'admin', '2026-02-03T00:00:00.000Z'),
    ];
    expect(violations(table, RULE)).toHaveLength(1);
  });

  it('ignores a course that is not published', () => {
    table.courseReviewEvents = [];
    table.courses[0] = { ...table.courses[0], status: 'archived' };
    expect(violations(table, RULE)).toEqual([]);
  });
});

describe('course-review-event-actor', () => {
  const RULE = 'course-review-event-actor';

  it.each([
    ['approved', 'admin'],
    ['changes_requested', 'admin'],
    ['taken_down', 'admin'],
    ['restored', 'admin'],
    ['submitted', 'instructor'],
    ['withdrawn', 'instructor'],
    ['published', 'instructor'],
    ['published', 'system'],
  ] as const)('accepts a %s event by %s', (type, role) => {
    table.courseReviewEvents.push(event(type, role, AT));
    expect(violations(table, RULE)).toEqual([]);
  });

  it.each([
    ['approved', 'instructor'],
    ['approved', 'system'],
    ['changes_requested', 'instructor'],
    ['taken_down', 'instructor'],
    ['restored', 'system'],
    ['submitted', 'admin'],
    ['submitted', 'system'],
    ['withdrawn', 'admin'],
    ['published', 'admin'],
  ] as const)('reports a %s event by %s', (type, role) => {
    table.courseReviewEvents.push(event(type, role, AT, 'bad'));
    expect(violations(table, RULE)).toMatchObject([
      { record: { courseId: 'c1', eventId: 'bad' } },
    ]);
  });
});
