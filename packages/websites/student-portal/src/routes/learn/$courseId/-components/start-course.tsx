/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { Spinner } from '@discava/common-shadcn/components/ui/spinner';
import { usePageTitle } from '@discava/common-shadcn/hooks/use-page-title';
import { useNavigate } from '@tanstack/react-router';
import { useEffect } from 'react';
import { useCoursePlayer } from '../../../../hooks/use-course-player';
import { Unavailable } from './course-player';

// Opens the learner's next lesson (the first shown lesson for someone new),
// or the course home when no lesson is shown, or for a reviewer. It replaces itself in the
// history, so Back from the lesson returns to where the learner came from. A
// reviewer isn't enrolled, so they aren't told they are.
export function StartCourse({ courseId }: { courseId: string }) {
  const navigate = useNavigate();
  const { course, error, isPlaceReady, nextLesson, retry, reviewer } =
    useCoursePlayer(courseId);
  usePageTitle(course?.title ?? 'Course');
  // A reviewer has no place in the course: they open its home.
  const lessonId = reviewer ? undefined : nextLesson?.lesson.lessonId;

  useEffect(() => {
    if (!isPlaceReady) return;
    void (lessonId
      ? navigate({
          to: '/learn/$courseId/lesson/$lessonId',
          params: { courseId, lessonId },
          replace: true,
          state: { enrolled: !reviewer },
        })
      : navigate({
          to: '/learn/$courseId/home',
          params: { courseId },
          replace: true,
          state: { enrolled: !reviewer },
        }));
  }, [isPlaceReady, lessonId, courseId, navigate, reviewer]);

  if (error) {
    return <Unavailable courseId={courseId} error={error} onRetry={retry} />;
  }
  return (
    <main
      className="mx-auto flex w-full max-w-3xl items-center justify-center gap-3 px-6 py-24 text-sm text-muted-foreground lg:px-8"
      role="status"
    >
      <Spinner role="presentation" aria-hidden="true" />
      Opening your course…
    </main>
  );
}
