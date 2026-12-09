/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { refreshInstructorCourseUpdatedAt } from '@discava/core-table';

type CoreTable = Parameters<typeof refreshInstructorCourseUpdatedAt>[0];

/**
 * Records that an instructor added, replaced or removed the course's preview,
 * so admin review sees a change. Sets the course's `previewChangedAt` and
 * `updatedAt` to one instant and copies it to the instructors. Transcode and
 * caption processing never call this.
 */
export const markPreviewChanged = async (
  coreTable: CoreTable,
  courseId: string,
) => {
  const at = new Date().toISOString();
  await coreTable.entities.course
    .patch({ courseId })
    .set({ previewChangedAt: at, updatedAt: at } as never)
    .go();
  await refreshInstructorCourseUpdatedAt(coreTable, courseId, at);
};

/** The manifest an instructor can play: its own once ready, else the previous version. */
export const previewPlayableManifest = (preview: {
  status: string;
  s3Key?: string;
  previousS3Key?: string;
}): string | undefined =>
  preview.status === 'ready' ? preview.s3Key : preview.previousS3Key;

/** A preview as the editor sees it (and course.view returns it). */
export const asPreviewSummary = (preview: {
  status: 'processing' | 'ready' | 'failed';
  failureReason?: 'too-long' | 'transcode-error';
  durationSeconds: number;
  submissionNonce: string;
  s3Key?: string;
  previousS3Key?: string;
}) => ({
  status: preview.status,
  ...(preview.failureReason && { failureReason: preview.failureReason }),
  durationSeconds: preview.durationSeconds,
  hasPlayableVersion: previewPlayableManifest(preview) !== undefined,
  submissionNonce: preview.submissionNonce,
});
