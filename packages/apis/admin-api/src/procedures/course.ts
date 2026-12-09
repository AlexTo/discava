/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { withCursor } from '@discava/common-server-utils/cursor';
import {
  approveCourse,
  type CoreTable,
  type CourseReviewOutcome,
  type CourseReviewState,
  courseReviewState,
  filterEffectivelyVisible,
  requestCourseChanges,
  restoreTakenDownCourse,
  takeDownCourse,
} from '@discava/core-table';
import { TRPCError } from '@trpc/server';
import { adminReviewActor } from '../helpers/course-review-actor.js';
import { adminProcedure } from '../init.js';
import {
  ApproveCourseInputSchema,
  CourseIdInputSchema,
  CourseQueueSummaryOutputSchema,
  GetAdminCourseOutputSchema,
  type IAdminCourseSummary,
  type IGetAdminCourseOutput,
  ListAdminCoursesInputSchema,
  ListAdminCoursesOutputSchema,
  RequestCourseChangesInputSchema,
  TakeDownCourseInputSchema,
} from '../schema/index.js';

// The admin course review screens (specs/20261130-002921-admin-course-review/
// contracts/admin-api-course.md). Reads only here; every transition is a
// core-table helper (helpers/course-review.ts), which also records the event
// and notifies the instructors in the same transaction.

type StoredCourse = NonNullable<
  Awaited<ReturnType<ReturnType<CoreTable['entities']['course']['get']>['go']>>
>['data'];

const NO_CONTENT_MESSAGE =
  'Add at least one visible content item before publishing the course';

// Names of each course's instructors, in the order their records were added.
// An instructor without a profile is left out.
const readInstructors = async (coreTable: CoreTable, courseIds: string[]) => {
  const memberships = await Promise.all(
    courseIds.map(async (courseId) => {
      const { data } = await coreTable.entities.courseInstructor.query
        .primary({ courseId })
        .go({ pages: 'all' });
      return {
        courseId,
        ids: data
          .slice()
          .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''))
          .map(({ instructorId }) => instructorId),
      };
    }),
  );
  const unique = [...new Set(memberships.flatMap(({ ids }) => ids))];
  const names = new Map<string, string>();
  let pending = unique.map((instructorId) => ({ instructorId }));
  for (let attempt = 0; pending.length > 0; attempt++) {
    if (attempt === 4) {
      throw new Error('Instructor profiles could not be read: throttled');
    }
    const { data, unprocessed } = await coreTable.entities.instructorProfile
      .get(pending)
      .go();
    for (const profile of data) {
      names.set(profile.instructorId, profile.displayName);
    }
    pending = unprocessed ?? [];
  }
  return new Map(
    memberships.map(({ courseId, ids }) => [
      courseId,
      {
        ids,
        names: ids.flatMap((id) => (names.has(id) ? [names.get(id)!] : [])),
      },
    ]),
  );
};

type Instructors = Awaited<ReturnType<typeof readInstructors>>;

type Curriculum = { updatedAt?: string }[];

// Content writes in instructor-api never touch the course record, so the
// course's last change is the latest of its own and every curriculum record's.
// A preview change stamps the course's `updatedAt` itself.
const lastChange = (
  course: NonNullable<StoredCourse>,
  curriculum: Curriculum,
) =>
  curriculum.reduce(
    (latest, { updatedAt }) =>
      updatedAt !== undefined && updatedAt > latest ? updatedAt : latest,
    course.updatedAt,
  );

const readCurriculum = async (coreTable: CoreTable, courseId: string) => {
  const {
    data: { module: modules, lesson: lessons, contentItem: contentItems },
  } = await coreTable.collections.curriculum({ courseId }).go({ pages: 'all' });
  return { modules, lessons, contentItems };
};

const toSummary = (
  course: NonNullable<StoredCourse>,
  state: CourseReviewState,
  instructors: Instructors,
  curriculum: Curriculum = [],
): IAdminCourseSummary => ({
  courseId: course.courseId,
  title: course.title,
  state,
  takenDown: course.takedown !== undefined,
  instructorNames: instructors.get(course.courseId)?.names ?? [],
  priceAmount: course.priceAmount,
  ...(course.priceCurrency !== undefined && { currency: course.priceCurrency }),
  ...(state === 'in_review' &&
    course.submittedForReviewAt !== undefined && {
      submittedAt: course.submittedForReviewAt,
    }),
  updatedAt: lastChange(course, curriculum),
  ...(state === 'in_review' &&
    course.submittedForReviewAt !== undefined && {
      changedAfterSubmission:
        lastChange(course, curriculum) > course.submittedForReviewAt,
    }),
});

// The courses behind a page of queue entries, in the entries' order. An entry
// whose course is gone is left out.
const readCourses = async (coreTable: CoreTable, courseIds: string[]) => {
  const found = new Map<string, NonNullable<StoredCourse>>();
  let pending = courseIds.map((courseId) => ({ courseId }));
  for (let attempt = 0; pending.length > 0; attempt++) {
    if (attempt === 4) {
      throw new Error('Courses could not be read: throttled');
    }
    const { data, unprocessed } = await coreTable.entities.course
      .get(pending)
      .go();
    for (const course of data) {
      found.set(course.courseId, course);
    }
    pending = unprocessed ?? [];
  }
  return courseIds.flatMap((id) => (found.has(id) ? [found.get(id)!] : []));
};

// `in_review` is the queue, oldest submission first. Every other state is the
// status index, newest first (course IDs are UUIDv7), with taken_down and
// archived splitting the archived courses on `takedown`, and draft and
// archived leaving out the courses waiting for review. `title` keeps the
// courses whose title contains it, ignoring case.
const readPage = async (
  coreTable: CoreTable,
  state: CourseReviewState,
  title: string | undefined,
  cursor: string | undefined,
  limit: number,
) => {
  const needle = title?.toLowerCase();
  const matches = (course: NonNullable<StoredCourse>) =>
    needle === undefined || course.title.toLowerCase().includes(needle);
  // Narrowed by the queue branch below, which never reads the status index.
  const status = state === 'taken_down' ? 'archived' : state;
  // `limit` counts items before the filters, so a page can come back short or
  // empty with a cursor. Read on until `limit` are kept or the index ends; the
  // cursor then resumes after the last item read.
  const courses: NonNullable<StoredCourse>[] = [];
  let next: string | null = cursor ?? null;
  do {
    const from: string | undefined = next ?? undefined;
    const size = limit - courses.length;
    let read: NonNullable<StoredCourse>[];
    if (state === 'in_review') {
      const page = await withCursor(cursor, () =>
        coreTable.entities.courseReviewQueueEntry.query
          .primary({})
          .go({ cursor: from, limit: size }),
      );
      read = await readCourses(
        coreTable,
        page.data.map(({ courseId }) => courseId),
      );
      next = page.cursor;
    } else {
      const page = await withCursor(cursor, () =>
        coreTable.entities.course.query
          .byStatus({ status: status as Exclude<typeof status, 'in_review'> })
          .where(
            ({ submittedForReviewAt, takedown }, { exists, notExists }) => {
              const notWaiting = notExists(submittedForReviewAt);
              if (state === 'taken_down') {
                return `${notWaiting} AND ${exists(takedown)}`;
              }
              if (state === 'archived') {
                return `${notWaiting} AND ${notExists(takedown)}`;
              }
              return notWaiting;
            },
          )
          .go({ cursor: from, limit: size, order: 'desc' }),
      );
      read = page.data;
      next = page.cursor;
    }
    courses.push(...read.filter(matches));
  } while (courses.length < limit && next !== null);
  return { courses, cursor: next };
};

const listCourses = adminProcedure
  .input(ListAdminCoursesInputSchema)
  .output(ListAdminCoursesOutputSchema)
  .query(async ({ ctx, input }) => {
    const { state, title, cursor, limit } = input;
    const page = await readPage(ctx.coreTable, state, title, cursor, limit);
    const instructors = await readInstructors(
      ctx.coreTable,
      page.courses.map(({ courseId }) => courseId),
    );
    // Only the queue shows content changes, and it is short.
    const curricula = new Map<string, Curriculum>();
    if (state === 'in_review') {
      await Promise.all(
        page.courses.map(async ({ courseId }) => {
          const { modules, lessons, contentItems } = await readCurriculum(
            ctx.coreTable,
            courseId,
          );
          curricula.set(courseId, [...modules, ...lessons, ...contentItems]);
        }),
      );
    }
    return {
      items: page.courses.map((course) =>
        toSummary(course, state, instructors, curricula.get(course.courseId)),
      ),
      cursor: page.cursor ?? null,
    };
  });

const queueSummary = adminProcedure
  .output(CourseQueueSummaryOutputSchema)
  .query(async ({ ctx }) => {
    // Tens of entries in one partition, oldest first.
    const { data } = await ctx.coreTable.entities.courseReviewQueueEntry.query
      .primary({})
      .go({ pages: 'all' });
    return {
      waiting: data.length,
      oldestSubmittedAt: data[0]?.submittedAt ?? null,
    };
  });

// The course as `course.get` returns it; also what each transition returns.
const loadCourse = async (
  coreTable: CoreTable,
  courseId: string,
  callerId: string,
): Promise<IGetAdminCourseOutput> => {
  const { data: course } = await coreTable.entities.course
    .get({ courseId })
    .go();
  if (!course) {
    throw new TRPCError({ code: 'NOT_FOUND' });
  }
  const [instructors, { modules, lessons, contentItems }, { data: events }] =
    await Promise.all([
      readInstructors(coreTable, [courseId]),
      readCurriculum(coreTable, courseId),
      coreTable.entities.courseReviewEvent.query
        .primary({ courseId })
        .go({ pages: 'all', order: 'desc' }),
    ]);
  const visible = filterEffectivelyVisible({ modules, lessons, contentItems });
  const state = courseReviewState(course);
  return {
    ...toSummary(course, state, instructors, [
      ...modules,
      ...lessons,
      ...contentItems,
    ]),
    description: course.description ?? '',
    moduleCount: visible.modules.length,
    lessonCount: visible.lessons.length,
    itemCount: visible.contentItems.length,
    ...(course.takedown !== undefined && {
      takedown: {
        at: course.takedown.at,
        byName: course.takedown.byName,
        reason: course.takedown.reason,
      },
    }),
    history: events.map((event) => ({
      eventId: event.eventId,
      type: event.type,
      occurredAt: event.occurredAt,
      actorName: event.actorName,
      actorRole: event.actorRole,
      ...(event.message !== undefined && { message: event.message }),
    })),
    wasPublished: course.publishedAt !== undefined,
    teachesCourse: instructors.get(courseId)?.ids.includes(callerId) ?? false,
  };
};

const getCourse = adminProcedure
  .input(CourseIdInputSchema)
  .output(GetAdminCourseOutputSchema)
  .query(({ ctx, input }) =>
    loadCourse(ctx.coreTable, input.courseId, ctx.user.sub),
  );

// Maps a transition's refusal to the contract's errors.
const refuse = (
  outcome: Exclude<CourseReviewOutcome['outcome'], 'ok'>,
  gone: string,
): never => {
  switch (outcome) {
    case 'not_found':
      throw new TRPCError({ code: 'NOT_FOUND' });
    case 'teaches_course':
      throw new TRPCError({
        code: 'FORBIDDEN',
        message: "You can't review a course you teach",
      });
    case 'no_visible_content':
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: NO_CONTENT_MESSAGE,
      });
    case 'content_changed':
      throw new TRPCError({
        code: 'CONFLICT',
        message: 'The course content changed. Try again',
      });
    default:
      throw new TRPCError({ code: 'CONFLICT', message: gone });
  }
};

// What a course's `updatedAt` past the reviewer's read stands for: a preview
// change and a withdraw and resubmit stamp it without touching the details.
const stampedChange = (course: NonNullable<StoredCourse>) =>
  course.updatedAt === course.previewChangedAt
    ? 'the preview video'
    : course.updatedAt === course.submittedForReviewAt
      ? 'the submission, which was withdrawn and sent again'
      : 'the course details';

// Refuses an approval of a waiting course that changed after the
// administrator last read it, naming what changed. An edit between this read
// and the approval is not caught; the window is the length of one request.
const refuseUnseenChanges = async (
  coreTable: CoreTable,
  courseId: string,
  reviewedUpTo: string,
) => {
  const { data: course } = await coreTable.entities.course
    .get({ courseId })
    .go();
  if (!course || courseReviewState(course) !== 'in_review') {
    return;
  }
  const { modules, lessons, contentItems } = await readCurriculum(
    coreTable,
    courseId,
  );
  const changed = [
    ...(course.updatedAt > reviewedUpTo ? [stampedChange(course)] : []),
    ...[...modules, ...lessons, ...contentItems]
      .filter(
        ({ updatedAt }) => updatedAt !== undefined && updatedAt > reviewedUpTo,
      )
      .map(({ title }) => `"${title}"`),
  ];
  if (changed.length === 0) {
    return;
  }
  const shown = changed.slice(0, 5).join(', ');
  const more = changed.length > 5 ? ` and ${changed.length - 5} more` : '';
  throw new TRPCError({
    code: 'CONFLICT',
    message: `The course changed after you opened it: ${shown}${more}. Look through it again, then approve`,
  });
};

const approve = adminProcedure
  .input(ApproveCourseInputSchema)
  .output(GetAdminCourseOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const { sub } = ctx.user;
    await refuseUnseenChanges(
      ctx.coreTable,
      input.courseId,
      input.reviewedUpTo,
    );
    const result = await approveCourse({
      coreTable: ctx.coreTable,
      courseId: input.courseId,
      actor: await adminReviewActor(ctx.coreTable, ctx.user),
    });
    if (result.outcome !== 'ok') {
      return refuse(
        result.outcome,
        'The course is no longer waiting for review',
      );
    }
    return loadCourse(ctx.coreTable, input.courseId, sub);
  });

const requestChanges = adminProcedure
  .input(RequestCourseChangesInputSchema)
  .output(GetAdminCourseOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const { sub } = ctx.user;
    const result = await requestCourseChanges({
      coreTable: ctx.coreTable,
      courseId: input.courseId,
      message: input.feedback,
      actor: await adminReviewActor(ctx.coreTable, ctx.user),
    });
    if (result.outcome !== 'ok') {
      return refuse(
        result.outcome,
        'The course is no longer waiting for review',
      );
    }
    return loadCourse(ctx.coreTable, input.courseId, sub);
  });

const takeDown = adminProcedure
  .input(TakeDownCourseInputSchema)
  .output(GetAdminCourseOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const { sub } = ctx.user;
    const { data: stored } = await ctx.coreTable.entities.course
      .get({ courseId: input.courseId })
      .go();
    if (
      stored?.status === 'archived' &&
      stored.publishedAt === undefined &&
      !stored.takedown
    ) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'Only a course that was published can be taken down',
      });
    }
    const result = await takeDownCourse({
      coreTable: ctx.coreTable,
      courseId: input.courseId,
      message: input.reason,
      actor: await adminReviewActor(ctx.coreTable, ctx.user),
    });
    if (result.outcome !== 'ok') {
      return refuse(result.outcome, 'The course is no longer published');
    }
    return loadCourse(ctx.coreTable, input.courseId, sub);
  });

const restore = adminProcedure
  .input(CourseIdInputSchema)
  .output(GetAdminCourseOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const { sub } = ctx.user;
    const result = await restoreTakenDownCourse({
      coreTable: ctx.coreTable,
      courseId: input.courseId,
      actor: await adminReviewActor(ctx.coreTable, ctx.user),
    });
    if (result.outcome !== 'ok') {
      return refuse(result.outcome, 'The course is no longer taken down');
    }
    return loadCourse(ctx.coreTable, input.courseId, sub);
  });

export {
  approve,
  getCourse,
  listCourses,
  queueSummary,
  requestChanges,
  restore,
  takeDown,
};
