/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Entity } from 'electrodb';
import { getDynamoDBClient, resolveTableName } from '../client.js';

// One per course waiting for review, all in one partition (the queue is tens
// of entries), sorted by when each was submitted, so a query returns them
// oldest first. Created in the transaction that submits the course and
// deleted in the one that withdraws or decides it, by helpers/course-review.ts.
export const createCourseReviewQueueEntryEntity = async () =>
  new Entity(
    {
      model: {
        entity: 'courseReviewQueueEntry',
        version: '1',
        service: 'CoreTable',
      },
      attributes: {
        courseId: {
          type: 'string',
          required: true,
        },
        // Equals the course's `submittedForReviewAt`.
        submittedAt: {
          type: 'string',
          required: true,
        },
        // Whether the course was taken down before this submission.
        takenDown: {
          type: 'boolean',
          required: true,
        },
      },
      indexes: {
        primary: {
          pk: {
            field: 'pk',
            composite: [],
          },
          sk: {
            field: 'sk',
            composite: ['submittedAt', 'courseId'],
          },
        },
      },
    },
    { client: getDynamoDBClient(), table: await resolveTableName() },
  );
