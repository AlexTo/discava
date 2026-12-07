/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

// A course as core-table's `takeDownCourse` leaves it (pinned by that
// helper's own tests): archived, with `takedown` recording who, why and the
// status it had. Learner-facing procedures must treat it as an archived
// course (spec FR-015, FR-016).
export const takenDown = <T extends object>(course: T) => ({
  ...course,
  status: 'archived' as const,
  publishedAt: '2026-01-15T00:00:00.000Z',
  takedown: {
    at: '2026-02-10T00:00:00.000Z',
    byUserId: 'admin-1',
    byName: 'Ada Admin',
    reason: 'Copied content',
    priorStatus: 'published' as const,
  },
});
