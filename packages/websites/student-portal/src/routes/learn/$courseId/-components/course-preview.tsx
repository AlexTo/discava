/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { ErrorAlert } from '@discava/common-shadcn/components/error-alert';
import { HlsVideo } from '@discava/common-shadcn/components/hls-video';
import { PendingButton } from '@discava/common-shadcn/components/pending-button';
import { apiErrorMessage } from '@discava/common-web-utils/api-errors';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useCoreApi } from '../../../../api';
import { CourseThumbnail } from '../../../../components/course-thumbnail';

const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, '0')}`;

/**
 * The course's preview video in the page header, in place of its image. The
 * image is the poster; the video's address (and its signed cookies) are asked
 * for only once the visitor presses play.
 */
export function CoursePreview({
  course,
  durationSeconds,
  reviewer = false,
}: {
  course: { courseId: string; title: string; imageKey?: string };
  durationSeconds: number;
  // An administrator reviewing the course: the preview is signed for them
  // by course.reviewPreviewVideoUrl, as the public one isn't for a course
  // that isn't published.
  reviewer?: boolean;
}) {
  const trpc = useCoreApi();
  const [requested, setRequested] = useState(false);
  const video = useQuery({
    ...(reviewer
      ? trpc.course.reviewPreviewVideoUrl
      : trpc.course.previewVideoUrl
    ).queryOptions({
      courseId: course.courseId,
    }),
    enabled: requested,
  });

  // Play preview is replaced by the player, so the player takes focus.
  const playerRef = useRef<HTMLDivElement>(null);
  const loaded = Boolean(video.data);
  useEffect(() => {
    if (loaded && requested) playerRef.current?.focus();
  }, [loaded, requested]);

  return (
    <div className="space-y-2">
      {video.data ? (
        <div ref={playerRef} tabIndex={-1} className="outline-none">
          <HlsVideo
            url={video.data.url}
            withCredentials={video.data.withCredentials}
            captions={video.data.captions}
            title={`Preview of ${course.title}`}
            className="aspect-video w-full overflow-hidden rounded-xl shadow-sm"
            autoPlay
          />
        </div>
      ) : (
        <div className="relative">
          <CourseThumbnail course={course} className="rounded-xl shadow-sm" />
          <div className="absolute inset-0 flex items-center justify-center rounded-xl bg-black/30">
            <PendingButton
              type="button"
              variant="secondary"
              pending={requested && video.isPending}
              pendingLabel="Loading preview…"
              onClick={() => setRequested(true)}
            >
              Play preview
            </PendingButton>
          </div>
        </div>
      )}
      <p className="text-sm text-muted-foreground">
        Preview this course · {clock(durationSeconds)}
      </p>
      {video.isError && (
        <ErrorAlert
          type="error"
          header="Couldn't load the preview"
          onRetry={() => void video.refetch()}
        >
          {apiErrorMessage(video.error)}
        </ErrorAlert>
      )}
    </div>
  );
}
