/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { CURRICULUM_ENTITIES } from './curriculum.js';

/**
 * Which of the core table's stream records can change a course's outline: any
 * change to a module, lesson or content item, and a new course (which gets
 * the empty outline). The outline's own writes are not here, so a rebuild
 * can't start another. A filter can't compare the old and new images, so the
 * `course-outline` handler asks `changesCourseOutline` of each record.
 *
 * The one definition the `course-outline` entry in STREAM_FEATURES (and so
 * the deployed stream router and local dev's event runner) is built from.
 */
export const COURSE_OUTLINE_STREAM_FILTERS: readonly {
  eventName: 'INSERT' | 'MODIFY' | 'REMOVE';
  image: 'NewImage' | 'OldImage';
  entities: readonly string[];
}[] = [
  { eventName: 'INSERT', image: 'NewImage', entities: CURRICULUM_ENTITIES },
  { eventName: 'MODIFY', image: 'NewImage', entities: CURRICULUM_ENTITIES },
  { eventName: 'REMOVE', image: 'OldImage', entities: CURRICULUM_ENTITIES },
  { eventName: 'INSERT', image: 'NewImage', entities: ['course'] },
];

/** A stream record, as GetRecords returns it and a Lambda receives it. */
export interface CourseOutlineStreamRecord {
  eventName?: string;
  dynamodb?: {
    NewImage?: Record<string, { S?: string } | undefined>;
    OldImage?: Record<string, { S?: string } | undefined>;
  };
}

/** Whether a stream record passes COURSE_OUTLINE_STREAM_FILTERS. */
export const matchesCourseOutlineStreamFilters = (
  record: CourseOutlineStreamRecord,
): boolean =>
  COURSE_OUTLINE_STREAM_FILTERS.some(
    ({ eventName, image, entities }) =>
      record.eventName === eventName &&
      entities.includes(record.dynamodb?.[image]?.__edb_e__?.S ?? ''),
  );

type Image = Record<string, unknown>;

/**
 * A stream record as the handler receives it: the parsed record, with
 * `NewImage` and `OldImage` unmarshalled to plain values.
 */
export interface ParsedStreamRecord {
  eventName?: string;
  dynamodb?: { NewImage?: Image; OldImage?: Image };
}

const isShownImage = (image: Image | undefined) =>
  image?.visibility === 'visible' && !image.archivedAt;

/**
 * Whether the record changes what a course's outline holds:
 * - a course appearing or going;
 * - a module, lesson or item that was shown appearing or going (new records
 *   in a published course start hidden, so they matter once published);
 * - a module, lesson or item whose `visibility`, `archivedAt` or `order`
 *   changed, or, for a module or lesson, its `title`.
 * Values are compared, never references. Anything else (a body, captions, a
 * `studentActivityCount`) leaves the outline as it was.
 */
export const changesCourseOutline = (record: ParsedStreamRecord): boolean => {
  const before = record.dynamodb?.OldImage;
  const after = record.dynamodb?.NewImage;
  const entity = (after ?? before)?.__edb_e__;
  if (entity === 'course') {
    return record.eventName === 'INSERT' || record.eventName === 'REMOVE';
  }
  if (!(CURRICULUM_ENTITIES as readonly unknown[]).includes(entity)) {
    return false;
  }
  if (record.eventName === 'INSERT') {
    return isShownImage(after);
  }
  if (record.eventName === 'REMOVE') {
    return isShownImage(before);
  }
  const attributes = ['visibility', 'archivedAt', 'order'];
  if (entity !== 'contentItem') {
    attributes.push('title');
  }
  return attributes.some((name) => before?.[name] !== after?.[name]);
};
