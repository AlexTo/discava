/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Entity } from 'electrodb';
import { getDynamoDBClient, resolveTableName } from '../client.js';

export const COURSE_REVIEW_EVENT_TYPES = [
  'submitted',
  'withdrawn',
  'approved',
  'changes_requested',
  'taken_down',
  'restored',
  'published',
] as const;
export type CourseReviewEventType = (typeof COURSE_REVIEW_EVENT_TYPES)[number];

export const COURSE_REVIEW_ACTOR_ROLES = [
  'instructor',
  'admin',
  'system',
] as const;
export type CourseReviewActorRole = (typeof COURSE_REVIEW_ACTOR_ROLES)[number];

// One step of a course's review history, appended in the transaction that
// changes the course. Lives in the course's partition but not in the
// `curriculum` collection, so no curriculum read returns it. Only
// helpers/course-review.ts creates them.
export const createCourseReviewEventEntity = async () =>
  new Entity(
    {
      model: {
        entity: 'courseReviewEvent',
        version: '1',
        service: 'CoreTable',
      },
      attributes: {
        courseId: {
          type: 'string',
          required: true,
          readOnly: true,
        },
        // A UUIDv7.
        eventId: {
          type: 'string',
          required: true,
          readOnly: true,
        },
        occurredAt: {
          type: 'string',
          required: true,
          readOnly: true,
        },
        // `published` is a direct publish with review off, or a backfilled or
        // seeded course.
        type: {
          type: COURSE_REVIEW_EVENT_TYPES,
          required: true,
          readOnly: true,
        },
        // The actor's Cognito `sub`; `system` for a backfill or a seeded course.
        actorId: {
          type: 'string',
          required: true,
          readOnly: true,
        },
        // The name when written, so the history reads the same after a rename.
        actorName: {
          type: 'string',
          required: true,
          readOnly: true,
        },
        actorRole: {
          type: COURSE_REVIEW_ACTOR_ROLES,
          required: true,
          readOnly: true,
        },
        // The feedback (`changes_requested`) or reason (`taken_down`), plain
        // text of 1 to 5,000 characters.
        message: {
          type: 'string',
          readOnly: true,
        },
      },
      indexes: {
        // One course's history, oldest first.
        primary: {
          pk: {
            field: 'pk',
            composite: ['courseId'],
          },
          sk: {
            field: 'sk',
            composite: ['occurredAt', 'eventId'],
          },
        },
      },
    },
    { client: getDynamoDBClient(), table: await resolveTableName() },
  );
