/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { useCoreTable } from '../test-support/core-table.js';

const coreTable = useCoreTable();

const event = {
  courseId: 'course-1',
  eventId: '0190aaaa-0000-7000-8000-000000000001',
  occurredAt: '2026-11-02T00:00:00.000Z',
  type: 'submitted',
  actorId: 'user-1',
  actorName: 'Erin Nguyen',
  actorRole: 'instructor',
} as const;

const keys = (params: unknown) =>
  (params as { Item?: Record<string, string>; Key?: Record<string, string> })
    .Item ?? (params as { Key: Record<string, string> }).Key;

describe('courseReviewEvent', () => {
  it('keys by course, then time and event id', () => {
    const { pk, sk } = keys(
      coreTable.entities.courseReviewEvent.create(event).params(),
    );
    expect(pk).toContain('course-1');
    expect(sk).toContain(event.occurredAt.toLowerCase());
    expect(sk).toContain(event.eventId.toLowerCase());
  });

  it('refuses a record without its required attributes or with a bad type or role', () => {
    for (const field of Object.keys(event)) {
      const record: Record<string, unknown> = { ...event };
      delete record[field];
      expect(() =>
        coreTable.entities.courseReviewEvent.create(record as never).params(),
      ).toThrow();
    }
    expect(() =>
      coreTable.entities.courseReviewEvent
        .create({ ...event, type: 'deleted' } as never)
        .params(),
    ).toThrow();
    expect(() =>
      coreTable.entities.courseReviewEvent
        .create({ ...event, actorRole: 'student' } as never)
        .params(),
    ).toThrow();
  });

  it('accepts a message and the system role', () => {
    expect(() =>
      coreTable.entities.courseReviewEvent
        .create({
          ...event,
          type: 'taken_down',
          actorRole: 'system',
          message: 'Because',
        })
        .params(),
    ).not.toThrow();
  });

  it('cannot be patched, as every attribute is read only', () => {
    expect(() =>
      coreTable.entities.courseReviewEvent
        .patch({
          courseId: 'course-1',
          occurredAt: event.occurredAt,
          eventId: event.eventId,
        })
        .set({ message: 'changed' } as never)
        .params(),
    ).toThrow();
  });

  it('is not returned by the curriculum collection, and a read finds only its course', () => {
    const curriculum = JSON.stringify(
      coreTable.collections.curriculum({ courseId: 'course-1' }).params(),
    );
    expect(curriculum).not.toContain('coursereviewevent');
    const query = JSON.stringify(
      coreTable.entities.courseReviewEvent.query
        .primary({ courseId: 'course-1' })
        .params(),
    );
    expect(query).toContain('coursereviewevent');
    expect(query).not.toContain('course-2');
  });
});

describe('courseReviewQueueEntry', () => {
  const entry = {
    courseId: 'course-1',
    submittedAt: '2026-11-02T00:00:00.000Z',
    takenDown: false,
  };

  it('sits in one fixed partition, whatever the course', () => {
    const a = keys(
      coreTable.entities.courseReviewQueueEntry.create(entry).params(),
    );
    const b = keys(
      coreTable.entities.courseReviewQueueEntry
        .create({ ...entry, courseId: 'course-2' })
        .params(),
    );
    expect(a.pk).toBe(b.pk);
    expect(a.sk).not.toBe(b.sk);
    expect(a.sk).toBe(
      `$coursereviewqueueentry_1#submittedat_${entry.submittedAt.toLowerCase()}#courseid_course-1`,
    );
  });

  it('is read oldest first by default', () => {
    const params = coreTable.entities.courseReviewQueueEntry.query
      .primary({})
      .params() as { ScanIndexForward?: boolean };
    expect(params.ScanIndexForward ?? true).toBe(true);
  });

  it('refuses a record without its attributes', () => {
    for (const field of Object.keys(entry)) {
      const record: Record<string, unknown> = { ...entry };
      delete record[field];
      expect(() =>
        coreTable.entities.courseReviewQueueEntry
          .create(record as never)
          .params(),
      ).toThrow();
    }
  });
});

describe('course review attributes', () => {
  const course = {
    courseId: 'course-1',
    title: 'A course',
    certificatesEnabled: true,
    priceAmount: 0,
    priceCurrency: 'USD',
    certificateCriteria: { version: 1, requireQuizPass: false },
  };
  const takedown = {
    at: '2026-11-02T00:00:00.000Z',
    byUserId: 'admin-1',
    byName: 'Ada',
    reason: 'Copied',
    priorStatus: 'published',
  } as const;

  it('keeps submittedForReviewAt and takedown optional and settable', () => {
    expect(() =>
      coreTable.entities.course.create(course).params(),
    ).not.toThrow();
    expect(() =>
      coreTable.entities.course
        .create({
          ...course,
          submittedForReviewAt: '2026-11-02T00:00:00.000Z',
          takedown,
        })
        .params(),
    ).not.toThrow();
    expect(() =>
      coreTable.entities.course
        .patch({ courseId: 'course-1' })
        .remove(['submittedForReviewAt', 'takedown'])
        .params(),
    ).not.toThrow();
  });

  it('refuses a takedown with a bad prior status or a missing part', () => {
    expect(() =>
      coreTable.entities.course
        .create({
          ...course,
          takedown: { ...takedown, priorStatus: 'draft' as never },
        })
        .params(),
    ).toThrow();
    const { reason: _r, ...partial } = takedown;
    expect(() =>
      coreTable.entities.course
        .create({ ...course, takedown: partial as never })
        .params(),
    ).toThrow();
  });
});
