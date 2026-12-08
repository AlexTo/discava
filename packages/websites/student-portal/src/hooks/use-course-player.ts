/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type {
  IContentItemRef,
  IEnrolment,
  IViewCourseOutput,
} from '@discava/core-api';
import {
  type QueryClient,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useMemo } from 'react';
import { useCoreApi } from '../api';

export type PlayerCourse = IViewCourseOutput;
export type PlayerModule = PlayerCourse['modules'][number];
export type PlayerLesson = PlayerModule['lessons'][number];
export type PlayerItem = PlayerLesson['contentItems'][number];

// A lesson with where it sits in the course, in course order.
export interface CourseLesson {
  module: PlayerModule;
  moduleIndex: number;
  lesson: PlayerLesson;
}

// When an assignment lesson's item is due, if it has a due date.
export const lessonDueAt = (lesson: PlayerLesson) => {
  const item = lesson.contentItems[0];
  return lesson.kind === 'assignment' && item?.type === 'assignment'
    ? item.dueAt
    : undefined;
};

// The tRPC error code a query or mutation failed with, e.g. 'FORBIDDEN'.
export const errorCode = (error: unknown) =>
  (error as { data?: { code?: string } } | null)?.data?.code;

// Whether the course is no longer the caller's to read: course.view answers
// FORBIDDEN or NOT_FOUND once their enrolment ended, even if an earlier answer
// is still cached.
const isUnavailable = (error: unknown) =>
  ['FORBIDDEN', 'NOT_FOUND'].includes(errorCode(error) ?? '');

// What the course home and lesson pages read from useCoursePlayer. Spelled
// out rather than inferred: the inferred type names tRPC's internal error
// shapes, which tsc can't reference from here (TS2883).
export interface CoursePlayer {
  // Whether course.view is still loading, and why it failed if it did.
  isPending: boolean;
  error: unknown;
  // Asks for the course again after it failed to load.
  retry: () => void;
  course: PlayerCourse | undefined;
  enrolment: IEnrolment | null | undefined;
  // An administrator reading the course to review it (course.view's
  // `viewer`): read-only, with none of a learner's own data.
  reviewer: boolean;
  readOnly: boolean;
  lessons: CourseLesson[];
  completedItemIds: Set<string>;
  isLessonComplete: (lesson: PlayerLesson) => boolean;
  // Items added to a lesson after the student completed it: visible, not
  // completed, in a lesson progress recalculation has marked completed.
  newItemIds: Set<string>;
  newItemCount: (lesson: PlayerLesson) => number;
  nextLesson: CourseLesson | undefined;
  // Whether every lesson that has items is complete. Lessons with no items
  // have nothing to complete and don't count; a course with none isn't done.
  allDone: boolean;
  // Whether the learner's place is known: the course, their completions and
  // their lesson progress have all loaded, so nextLesson is where they are.
  isPlaceReady: boolean;
}

// Marks an item done; see useCompleteItem.
export interface CompleteItem {
  mutate: (item: IContentItemRef) => void;
  isPending: boolean;
  error: { message: string } | null;
}

// Progress recalculation runs from the core table's stream a few seconds after
// a completion (#237). Until it has, the player refetches the student's lesson
// progress and enrolment every couple of seconds, so the course's progress
// catches up without a reload, then stops, or gives up after a while.
const RECALCULATION_POLL_MS = 2_000;
// Measured on the development stage, recalculation took 8.7 to 21 s.
const RECALCULATION_WAIT_MS = 60_000;

type CoreApi = ReturnType<typeof useCoreApi>;

interface AwaitedRecalculation {
  until: number;
  // The enrolment's progress when the completion was made; undefined when the
  // enrolment hadn't loaded yet, in which case the first one to load is taken
  // as the baseline (it was requested before the recalculation could land).
  before: string | undefined;
}

const awaitedKey = (courseId: string) =>
  ['progressRecalculation', courseId] as const;

const enrolmentProgress = (
  queryClient: QueryClient,
  trpc: CoreApi,
  courseId: string,
) => {
  const enrolment = queryClient.getQueryData(
    trpc.course.myEnrolment.queryKey({ courseId }),
  );
  return {
    loaded: enrolment != null,
    key: JSON.stringify([enrolment?.status, enrolment?.progressPercent]),
    // Recalculation writes the percentage and then, separately, the
    // completion; until both are in, 100% isn't the end of it.
    settled:
      enrolment?.progressPercent !== 100 || enrolment.status === 'completed',
  };
};

const refetchProgress = (
  queryClient: QueryClient,
  trpc: CoreApi,
  courseId: string,
) => {
  void queryClient.invalidateQueries({
    queryKey: trpc.course.myLessonProgress.queryKey({ courseId }),
  });
  void queryClient.invalidateQueries({
    queryKey: trpc.course.myEnrolment.queryKey({ courseId }),
  });
};

// Drops what the course player cached for a course, once the student's
// enrolment in it has ended (they left, or a refund ended it): none of it is
// theirs to see any more.
export const removeCoursePlayerQueries = (
  queryClient: QueryClient,
  trpc: CoreApi,
  courseId: string,
) => {
  for (const queryKey of [
    trpc.course.view.queryKey({ courseId }),
    trpc.course.myItemCompletions.queryKey({ courseId }),
    trpc.course.myLessonProgress.queryKey({ courseId }),
    trpc.certificate.requirements.queryKey({ courseId }),
    trpc.announcement.list.infiniteQueryKey({ courseId }),
    awaitedKey(courseId),
  ]) {
    queryClient.removeQueries({ queryKey });
  }
};

// Starts waiting for the recalculation a completion causes.
export const awaitProgressRecalculation = (
  queryClient: QueryClient,
  trpc: CoreApi,
  courseId: string,
) => {
  queryClient.setQueryData<AwaitedRecalculation>(awaitedKey(courseId), {
    until: Date.now() + RECALCULATION_WAIT_MS,
    before: (() => {
      const baseline = enrolmentProgress(queryClient, trpc, courseId);
      return baseline.loaded ? baseline.key : undefined;
    })(),
  });
  refetchProgress(queryClient, trpc, courseId);
};

// The progress queries' refetchInterval: poll while a recalculation is
// awaited. Recalculation writes lesson progress before the enrolment, so a
// changed enrolment means it has landed; one last refetch of both then picks
// up whatever the poll last missed.
const pollWhileRecalculating =
  (queryClient: QueryClient, trpc: CoreApi, courseId: string) =>
  (): number | false => {
    const awaited = queryClient.getQueryData<AwaitedRecalculation>(
      awaitedKey(courseId),
    );
    if (!awaited) {
      return false;
    }
    const now = enrolmentProgress(queryClient, trpc, courseId);
    if (
      awaited.before === undefined &&
      now.loaded &&
      Date.now() < awaited.until
    ) {
      queryClient.setQueryData<AwaitedRecalculation>(awaitedKey(courseId), {
        ...awaited,
        before: now.key,
      });
      return RECALCULATION_POLL_MS;
    }
    if (
      Date.now() >= awaited.until ||
      (awaited.before !== undefined &&
        now.key !== awaited.before &&
        now.settled)
    ) {
      queryClient.removeQueries({
        queryKey: awaitedKey(courseId),
        exact: true,
      });
      refetchProgress(queryClient, trpc, courseId);
      return false;
    }
    return RECALCULATION_POLL_MS;
  };

// Everything the course home and lesson pages show about the caller's place
// in a course: its curriculum as they may see it (course.view), the items
// they've completed (myItemCompletions) and each lesson's state
// (myLessonProgress).
//
// A lesson counts as complete once progress recalculation says so, or as soon
// as every item in it is completed here: recalculation runs a few seconds
// after a completion, and the outline shouldn't wait for it. A lesson it has
// marked completed stays complete when new items are added.
export function useCoursePlayer(courseId: string): CoursePlayer {
  const trpc = useCoreApi();
  const courseQuery = useQuery(trpc.course.view.queryOptions({ courseId }));
  // A failed refetch keeps the cached course; when it failed because the
  // course is no longer the caller's, that copy must not be shown.
  const unavailable = isUnavailable(courseQuery.error);
  // A reviewer has no enrolment, completions or progress, and each of these
  // would throw for them, so they aren't asked for.
  const course = unavailable ? undefined : courseQuery.data;
  const reviewer = course?.viewer === 'reviewer';
  // Only for a course the caller may read: course.view answers FORBIDDEN or
  // NOT_FOUND for anyone else, and these would only say the same.
  const enabled = courseQuery.isSuccess && !reviewer;
  const completionsQuery = useQuery(
    trpc.course.myItemCompletions.queryOptions({ courseId }, { enabled }),
  );
  const queryClient = useQueryClient();
  const refetchInterval = pollWhileRecalculating(queryClient, trpc, courseId);
  const progressQuery = useQuery(
    trpc.course.myLessonProgress.queryOptions(
      { courseId },
      { enabled, refetchInterval },
    ),
  );
  const enrolmentQuery = useQuery(
    trpc.course.myEnrolment.queryOptions(
      { courseId },
      { enabled, refetchInterval },
    ),
  );

  const derived = useMemo(() => {
    const lessons: CourseLesson[] = (course?.modules ?? []).flatMap(
      (module, moduleIndex) =>
        module.lessons.map((lesson) => ({ module, moduleIndex, lesson })),
    );
    const completedItemIds = new Set(
      (completionsQuery.data?.items ?? []).map((item) => item.contentItemId),
    );
    const recalculatedComplete = new Set(
      (progressQuery.data?.lessons ?? [])
        .filter((lesson) => lesson.status === 'completed')
        .map((lesson) => lesson.lessonId),
    );
    const isLessonComplete = (lesson: PlayerLesson) =>
      recalculatedComplete.has(lesson.lessonId) ||
      (lesson.contentItems.length > 0 &&
        lesson.contentItems.every((item) =>
          completedItemIds.has(item.contentItemId),
        ));
    // A completed lesson stays complete when content is added to it; what was
    // added is new to the student (see the Progress and completion design
    // doc).
    const newItemIds = new Set(
      lessons
        .filter(({ lesson }) => recalculatedComplete.has(lesson.lessonId))
        .flatMap(({ lesson }) => lesson.contentItems)
        .filter((item) => !completedItemIds.has(item.contentItemId))
        .map((item) => item.contentItemId),
    );
    const newItemCount = (lesson: PlayerLesson) =>
      lesson.contentItems.filter((item) => newItemIds.has(item.contentItemId))
        .length;
    // A lesson with no items has nothing to complete (progress recalculation
    // never writes a record for it), so Continue and "all done" skip it.
    const withItems = lessons.filter(
      ({ lesson }) => lesson.contentItems.length > 0,
    );
    const allDone =
      withItems.length > 0 &&
      withItems.every(({ lesson }) => isLessonComplete(lesson));
    // Where "Continue" goes: the first lesson not yet complete, then the
    // first with new items, then the first lesson once everything is done.
    const nextLesson =
      withItems.find(({ lesson }) => !isLessonComplete(lesson)) ??
      withItems.find(({ lesson }) => newItemCount(lesson) > 0) ??
      lessons[0];
    return {
      lessons,
      completedItemIds,
      isLessonComplete,
      newItemIds,
      newItemCount,
      nextLesson,
      allDone,
    };
  }, [course, completionsQuery.data, progressQuery.data]);

  // A completions or progress query that failed before loading would leave
  // the place never ready; a failed background refetch keeps its data and
  // is not an error here.
  const error =
    courseQuery.error ??
    (completionsQuery.data ? null : completionsQuery.error) ??
    (progressQuery.data ? null : progressQuery.error);

  return {
    isPending: courseQuery.isPending,
    error,
    retry: () => {
      for (const query of [courseQuery, completionsQuery, progressQuery]) {
        if (query.isError) void query.refetch();
      }
    },
    course,
    enrolment: unavailable ? undefined : enrolmentQuery.data,
    reviewer,
    // An archived course is read-only: its items can't be completed. A
    // reviewer's reading is never saved.
    readOnly: reviewer || course?.status === 'archived',
    isPlaceReady:
      courseQuery.isSuccess &&
      (reviewer || (completionsQuery.isSuccess && progressQuery.isSuccess)),
    ...derived,
  };
}

// Marks a text or video item done (contentItem.complete). The completion
// shows at once; lesson progress and the enrolment's percentage follow once
// progress recalculation has run, which the player waits for.
export function useCompleteItem(courseId: string): CompleteItem {
  const trpc = useCoreApi();
  const queryClient = useQueryClient();
  const complete = useMutation(
    trpc.contentItem.complete.mutationOptions({
      onSuccess: (completion) => {
        queryClient.setQueryData(
          trpc.course.myItemCompletions.queryKey({ courseId }),
          (current) =>
            current?.items.some(
              (item) => item.contentItemId === completion.contentItemId,
            )
              ? current
              : { items: [...(current?.items ?? []), completion] },
        );
        awaitProgressRecalculation(queryClient, trpc, courseId);
      },
      onError: (error) => {
        // The item, its lesson or module was hidden or removed meanwhile:
        // refetch the curriculum so the page shows what's there now.
        if (errorCode(error) === 'NOT_FOUND') {
          void queryClient.invalidateQueries({
            queryKey: trpc.course.view.queryKey({ courseId }),
          });
        }
      },
    }),
  );
  return {
    mutate: complete.mutate,
    isPending: complete.isPending,
    error: complete.error,
  };
}
