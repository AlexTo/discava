/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { parseCertificateRef } from './-components/certificate-ref';

// What the admin routes keep in the address (see the url-state contract). An
// empty or over-long value is dropped. The key is returned as undefined rather
// than left out, or the router would carry the raw value through.

export const reviewsSearch = (
  search: Record<string, unknown>,
): { course: string | undefined; title: string | undefined } => {
  const title = typeof search.title === 'string' ? search.title.trim() : '';
  return {
    course:
      typeof search.course === 'string' &&
      search.course !== '' &&
      search.course.length <= 100
        ? search.course
        : undefined,
    title: title !== '' && title.length <= 200 ? title : undefined,
  };
};

export const certificatesSearch = (
  search: Record<string, unknown>,
): { id: string | undefined } => {
  const id =
    typeof search.id === 'string' ? parseCertificateRef(search.id) : '';
  return { id: id !== '' && id.length <= 100 ? id : undefined };
};

export const COURSE_STATES = [
  'in_review',
  'draft',
  'published',
  'taken_down',
  'archived',
] as const;
export type CourseState = (typeof COURSE_STATES)[number];

// The queue is the default, so it isn't written to the address. `title` is
// what the list is narrowed to.
export const coursesSearch = (
  search: Record<string, unknown>,
): { state: CourseState; title?: string | undefined } => {
  const title = typeof search.title === 'string' ? search.title.trim() : '';
  return {
    state: COURSE_STATES.find((state) => state === search.state) ?? 'in_review',
    title: title !== '' && title.length <= 200 ? title : undefined,
  };
};

// Where a course was opened from, so "Back to courses" returns to that list.
// Absent when the course was opened directly: back then goes to the queue.
export const courseSearch = (
  search: Record<string, unknown>,
): { state?: CourseState | undefined; title?: string | undefined } => {
  const title = typeof search.title === 'string' ? search.title.trim() : '';
  return {
    state: COURSE_STATES.find((state) => state === search.state),
    title: title !== '' && title.length <= 200 ? title : undefined,
  };
};
