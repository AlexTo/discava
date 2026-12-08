/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { matchesCourseReviewStreamFilters } from './course-review-stream.js';

const raw = (
  eventName: string,
  image: 'NewImage' | 'OldImage',
  entity: string,
) => ({ eventName, dynamodb: { [image]: { __edb_e__: { S: entity } } } });

describe('matchesCourseReviewStreamFilters', () => {
  it('takes a course entering the queue', () => {
    expect(
      matchesCourseReviewStreamFilters(
        raw('INSERT', 'NewImage', 'courseReviewQueueEntry'),
      ),
    ).toBe(true);
  });

  it('leaves out a record with no image', () => {
    expect(matchesCourseReviewStreamFilters({ eventName: 'INSERT' })).toBe(
      false,
    );
  });

  it.each([
    [
      'a course leaving the queue',
      raw('REMOVE', 'OldImage', 'courseReviewQueueEntry'),
    ],
    [
      'a queue entry changed',
      raw('MODIFY', 'NewImage', 'courseReviewQueueEntry'),
    ],
    ['a review event', raw('INSERT', 'NewImage', 'courseReviewEvent')],
    ['a course', raw('INSERT', 'NewImage', 'course')],
  ])('leaves out %s', (_name, record) => {
    expect(matchesCourseReviewStreamFilters(record)).toBe(false);
  });
});
