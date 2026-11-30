/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { CoreTable } from './core-table.js';
import {
  Cancelled,
  createFakeTable,
  type Operation,
  type Row,
} from './fake-transaction.js';

// An in-memory core table service for the helpers that publish and review
// courses: the curriculum, a course's instructors, its review events and
// queue, and notifications. It answers the reads those helpers make and runs
// `transaction.write` with the fake's all-or-nothing rules. Cast it to
// `CoreTable` to pass it to a helper.

const KEY_FIELDS = {
  course: ['courseId'],
  module: ['courseId', 'moduleId'],
  lesson: ['courseId', 'moduleId', 'lessonId'],
  contentItem: ['courseId', 'moduleId', 'lessonId', 'contentItemId'],
  courseInstructor: ['courseId', 'instructorId'],
  courseReviewEvent: ['courseId', 'occurredAt', 'eventId'],
  courseReviewQueueEntry: ['submittedAt', 'courseId'],
  notification: ['userId', 'occurredAt', 'id'],
  notificationState: ['userId'],
} as const;

type EntityName = keyof typeof KEY_FIELDS;

export const createFakeCourseService = () => {
  const table = createFakeTable({
    keyFields: { ...KEY_FIELDS } as unknown as Record<string, string[]>,
    createDefaults: { notification: { email: { state: 'pending' } } },
  });
  const entities = table.entities<Record<string, any>>();

  /** Run once, just before the next transaction: another request got in first. */
  let interference: (() => void) | undefined;
  const transactions: Operation[][] = [];

  const clone = (row: Row | undefined) =>
    row === undefined ? row : structuredClone(row);
  const rowsOf = (entity: EntityName, courseId?: string) =>
    table
      .rowsOf(entity)
      .filter((row) => courseId === undefined || row.courseId === courseId);
  const sorted = (rows: Row[], field: string, descending = false) =>
    [...rows].sort(
      (a, b) =>
        (a[field] < b[field] ? -1 : a[field] > b[field] ? 1 : 0) *
        (descending ? -1 : 1),
    );

  const read = (entity: EntityName) => ({
    ...entities[entity],
    get: (key: Row) => ({
      go: async () => ({
        data: clone(table.rows.get(table.keyOf(entity, key))) ?? null,
      }),
    }),
  });

  const service = {
    entities: {
      ...entities,
      course: read('course'),
      courseInstructor: {
        ...read('courseInstructor'),
        query: {
          primary: ({ courseId }: Row) => ({
            go: async () => ({
              data: rowsOf('courseInstructor', courseId).map(clone),
            }),
          }),
        },
      },
      courseReviewEvent: {
        ...entities.courseReviewEvent,
        query: {
          primary: ({ courseId }: Row) => ({
            go: async (options?: { order?: 'asc' | 'desc' }) => ({
              data: sorted(
                rowsOf('courseReviewEvent', courseId),
                'occurredAt',
                options?.order === 'desc',
              ).map(clone),
            }),
          }),
        },
      },
      notificationState: read('notificationState'),
    },
    collections: {
      curriculum: ({ courseId }: Row) => ({
        go: async () => ({
          data: {
            course: rowsOf('course', courseId).map(clone),
            module: rowsOf('module', courseId).map(clone),
            lesson: rowsOf('lesson', courseId).map(clone),
            contentItem: rowsOf('contentItem', courseId).map(clone),
          },
        }),
      }),
    },
    transaction: {
      write: (build: (entities: Record<string, any>) => Operation[]) => ({
        go: async () => {
          const operations = build(entities);
          transactions.push(operations);
          const before = interference;
          interference = undefined;
          before?.();
          try {
            table.transact(operations);
            return { canceled: false, data: [] as { code: string }[] };
          } catch (error) {
            if (error instanceof Cancelled) {
              return { canceled: true, data: error.reasons };
            }
            throw error;
          }
        },
      }),
    },
  };

  const put = (entity: EntityName, row: Row) =>
    table.rows.set(table.keyOf(entity, row), structuredClone(row));

  return {
    service: service as unknown as CoreTable,
    table,
    /** Writes a row as it would already be stored. */
    put,
    get: (entity: EntityName, key: Row) =>
      clone(table.rows.get(table.keyOf(entity, key))),
    rowsOf: (entity: EntityName, courseId?: string) =>
      rowsOf(entity, courseId).map(clone) as Row[],
    interfereOnce: (action: () => void) => {
      interference = action;
    },
    /** How many transactions were attempted. */
    transactionCount: () => transactions.length,
  };
};
