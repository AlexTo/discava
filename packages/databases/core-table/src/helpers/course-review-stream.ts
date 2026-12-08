/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
/**
 * Which of the core table's stream records tell administrators a course is
 * waiting: the INSERT of a `courseReviewQueueEntry`, written in the
 * transaction that submits a course. Leaving the queue is a REMOVE, and a
 * resubmission after changes were requested is a new entry, so each
 * submission matches once.
 *
 * The one definition the `course-review-notification` entry in
 * STREAM_FEATURES (and so the deployed stream router and local dev's event
 * runner) is built from.
 */
export const COURSE_REVIEW_STREAM_FILTERS: readonly {
  eventName: 'INSERT';
  image: 'NewImage';
  entities: readonly string[];
}[] = [
  {
    eventName: 'INSERT',
    image: 'NewImage',
    entities: ['courseReviewQueueEntry'],
  },
];

/** A stream record, as GetRecords returns it and a Lambda receives it. */
export interface CourseReviewStreamRecord {
  eventName?: string;
  dynamodb?: {
    NewImage?: Record<string, { S?: string } | undefined>;
    OldImage?: Record<string, { S?: string } | undefined>;
  };
}

/** Whether a stream record passes COURSE_REVIEW_STREAM_FILTERS. */
export const matchesCourseReviewStreamFilters = (
  record: CourseReviewStreamRecord,
): boolean =>
  COURSE_REVIEW_STREAM_FILTERS.some(
    ({ eventName, image, entities }) =>
      record.eventName === eventName &&
      entities.includes(record.dynamodb?.[image]?.__edb_e__?.S ?? ''),
  );
