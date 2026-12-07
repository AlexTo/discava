/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { readCourseReviewSettings } from '@discava/common-server-utils/course-review-settings';
import { transactionConflict } from '@discava/common-server-utils/trpc-api-base';
import { validatePrice } from '@discava/common-web-utils/price';
import {
  DEFAULT_CERTIFICATE_CRITERIA,
  ensureInstructorProfile,
  getConnection,
  isConditionalCheckFailed,
  normaliseFirstLessonPrompt,
  publishCourse as publishCourseInTable,
  refreshInstructorCourseUpdatedAt,
  setCertificateCriteria,
  VersionConflictError,
} from '@discava/core-table';
import { TRPCError } from '@trpc/server';
import { v7 as uuidv7 } from 'uuid';
import { getCourseOrThrow } from '../helpers/course-access.js';
import { instructorReviewActor } from '../helpers/course-review-actor.js';
import { loadCourseView } from '../helpers/course-view.js';
import { courseInstructorProcedure, courseProcedure } from '../init.js';
import {
  ArchiveCourseInputSchema,
  ArchiveCourseOutputSchema,
  CreateCourseInputSchema,
  CreateCourseOutputSchema,
  PublishCourseInputSchema,
  PublishCourseOutputSchema,
  RestoreCourseInputSchema,
  RestoreCourseOutputSchema,
  SetCertificateCriteriaInputSchema,
  SetCertificateCriteriaOutputSchema,
  SetCourseCertificatesInputSchema,
  SetCourseCertificatesOutputSchema,
  SetCourseFirstLessonPromptInputSchema,
  SetCourseFirstLessonPromptOutputSchema,
  SetCoursePriceInputSchema,
  SetCoursePriceOutputSchema,
  UpdateCourseInputSchema,
  UpdateCourseOutputSchema,
  ViewCourseInputSchema,
  ViewCourseOutputSchema,
} from '../schema/index.js';

export const createCourse = courseProcedure
  .input(CreateCourseInputSchema)
  .output(CreateCourseOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const coreTable = ctx.coreTable;
    const courseId = uuidv7();
    const { sub: currentUser } = ctx.user;
    const { title, description } = input;
    // Course.updatedAt is computed by ElectroDB at write time (not settable
    // here), so this is only an approximation of its real value, corrected
    // below once the course is read back.
    const courseUpdatedAt = new Date().toISOString();

    // The instructor's public profile, created with their first course. It
    // runs before the course transaction (its handle retries can't run inside
    // one) and is idempotent: a profile without a course breaks no invariant.
    await ensureInstructorProfile(coreTable, currentUser);

    // A course must always have at least one instructor, so the course and
    // its initial CourseInstructor row are written transactionally: either
    // both succeed or neither does. DynamoDB transactions don't return the
    // written attributes, so fetch the course back once the write commits.
    const { canceled } = await coreTable.transaction
      .write((entities) => [
        entities.course
          .create({
            courseId,
            title,
            description,
            certificatesEnabled: true,
            certificateCriteria: DEFAULT_CERTIFICATE_CRITERIA,
            priceAmount: 0,
            priceCurrency: 'USD',
          })
          .commit(),
        entities.courseInstructor
          .create({ courseId, instructorId: currentUser, courseUpdatedAt })
          .commit(),
      ])
      .go();

    if (canceled) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Failed to create course',
      });
    }

    const { data: course } = await coreTable.entities.course
      .get({ courseId })
      .go();
    if (!course) {
      throw new TRPCError({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Failed to create course',
      });
    }

    // The clock can tick between the two timestamps; the instructor's copy
    // has to be the course's own (#57). The creator is its only instructor.
    if (course.updatedAt !== courseUpdatedAt) {
      await coreTable.entities.courseInstructor
        .patch({ courseId, instructorId: currentUser })
        .set({ courseUpdatedAt: course.updatedAt })
        .go();
    }

    return course;
  });

// Changes a course's title and summary; a field left out is kept, and a blank
// description removes it. The public page and the search entry follow through
// the stream, as for the other course edits. Allowed in any course status.
export const updateCourse = courseInstructorProcedure(UpdateCourseInputSchema)
  .output(UpdateCourseOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const coreTable = ctx.coreTable;
    const { courseId, title } = input;
    const description = input.description?.trim();

    const patch = coreTable.entities.course.patch({ courseId });
    const set = {
      ...(title === undefined ? {} : { title }),
      ...(description ? { description } : {}),
    };
    const { data: course } = await (Object.keys(set).length === 0
      ? patch.remove(['description'])
      : description === ''
        ? patch.set(set).remove(['description'])
        : patch.set(set)
    ).go({ response: 'all_new' });

    await refreshInstructorCourseUpdatedAt(
      coreTable,
      courseId,
      course.updatedAt,
    );

    return course;
  });

export const archiveCourse = courseProcedure
  .input(ArchiveCourseInputSchema)
  .output(ArchiveCourseOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const coreTable = ctx.coreTable;
    const { courseId } = input;
    const { sub: currentUser } = ctx.user;

    // Only instructors teaching this specific course may archive it, not
    // just any member of the instructor group.
    const { data: membership } = await coreTable.entities.courseInstructor
      .get({ courseId, instructorId: currentUser })
      .go();
    if (!membership) {
      throw new TRPCError({ code: 'FORBIDDEN' });
    }

    // A course waiting for review is withdrawn first, so the review queue
    // never holds an archived course. The condition keeps that true when a
    // submission lands between a read and this write.
    try {
      const { data: course } = await coreTable.entities.course
        .patch({ courseId })
        .set({ status: 'archived' })
        .where(
          (attr, op) =>
            `${op.notExists(attr.submittedForReviewAt)} AND ${op.notExists(attr.takedown)}`,
        )
        .go({ response: 'all_new' });

      await refreshInstructorCourseUpdatedAt(
        coreTable,
        courseId,
        course.updatedAt,
      );

      return course;
    } catch (error) {
      if (!isConditionalCheckFailed(error)) {
        throw error;
      }
      const current = await getCourseOrThrow(coreTable, courseId);
      if (current.takedown) {
        throw tookDown();
      }
      if (current.submittedForReviewAt) {
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'Withdraw the course from review before archiving it',
        });
      }
      throw error;
    }
  });

// A taken-down course comes back only through review (FR-017).
const tookDown = () =>
  new TRPCError({
    code: 'PRECONDITION_FAILED',
    message: 'An administrator took this course down',
  });

const takenDownRestore = () =>
  new TRPCError({
    code: 'PRECONDITION_FAILED',
    message:
      'An administrator took this course down. Submit it for review to bring it back',
  });

const courseChanged = () =>
  new TRPCError({
    code: 'CONFLICT',
    message: 'The course was modified by another request; please retry',
  });

// A draft course becomes visible to students: published. Only a draft can
// be published, and only once it has content, so a course isn't opened up
// empty. Repeating it on a published course writes nothing. The rule and its
// transaction are core-table's `publishCourse`; this maps its outcomes.
export const publishCourse = courseInstructorProcedure(PublishCourseInputSchema)
  .output(PublishCourseOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const { courseId } = input;

    // With review required a course goes live only through an
    // administrator's approval (FR-001).
    if (readCourseReviewSettings().required) {
      throw new TRPCError({
        code: 'PRECONDITION_FAILED',
        message: 'Submit the course for review',
      });
    }

    const result = await publishCourseInTable({
      coreTable: ctx.coreTable,
      courseId,
      actor: await instructorReviewActor(ctx.coreTable, ctx.user),
    });
    switch (result.outcome) {
      case 'published':
      case 'already_published':
        return result.course;
      case 'not_found':
        throw new TRPCError({ code: 'NOT_FOUND' });
      case 'archived':
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: 'Restore the course before publishing it',
        });
      case 'in_review':
        throw new TRPCError({
          code: 'CONFLICT',
          message: 'Withdraw the course from review before publishing it',
        });
      case 'no_visible_content':
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message:
            'Add at least one visible content item before publishing the course',
        });
      case 'content_changed':
        throw new TRPCError({
          code: 'CONFLICT',
          message:
            "The course's content changed while publishing; please retry",
        });
      case 'transaction_conflict':
        throw transactionConflict();
      case 'course_changed':
        throw courseChanged();
    }
  });

// Brings an archived course back: to published if it has ever been
// published, otherwise to draft. A course that has been open to students
// never returns to draft, where deletes are permanent. Repeating it on a
// course that isn't archived writes nothing.
export const restoreCourse = courseInstructorProcedure(RestoreCourseInputSchema)
  .output(RestoreCourseOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const coreTable = ctx.coreTable;
    const { courseId } = input;

    const course = await getCourseOrThrow(coreTable, courseId);
    if (course.status !== 'archived') {
      return course;
    }
    if (course.takedown) {
      throw takenDownRestore();
    }

    try {
      const { data: restored } = await coreTable.entities.course
        .patch({ courseId })
        .set({ status: course.publishedAt ? 'published' : 'draft' })
        .where(
          (attr, op) =>
            `${op.eq(attr.status, 'archived')} AND ${op.notExists(attr.takedown)}`,
        )
        .go({ response: 'all_new' });
      await refreshInstructorCourseUpdatedAt(
        coreTable,
        courseId,
        restored.updatedAt,
      );
      return restored;
    } catch (error) {
      if (!isConditionalCheckFailed(error)) {
        throw error;
      }
      const current = await getCourseOrThrow(coreTable, courseId);
      if (current.status !== 'archived') {
        return current;
      }
      if (current.takedown) {
        throw takenDownRestore();
      }
      throw courseChanged();
    }
  });

// Whether completing the course issues a certificate. It only decides what
// happens from now on: certificates already issued are neither read nor
// written. Allowed in any course status.
export const setCourseCertificates = courseInstructorProcedure(
  SetCourseCertificatesInputSchema,
)
  .output(SetCourseCertificatesOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const coreTable = ctx.coreTable;
    const { courseId, enabled } = input;

    const { data: course } = await coreTable.entities.course
      .patch({ courseId })
      .set({ certificatesEnabled: enabled })
      .go({ response: 'all_new' });

    await refreshInstructorCourseUpdatedAt(
      coreTable,
      courseId,
      course.updatedAt,
    );

    return course;
  });

// The text new learners are asked about in the first lesson. Blank or null
// removes the course's own text, so it uses the default. No enrolment is read
// or written: learners who closed the prompt are not asked again. Allowed in
// any course status.
export const setCourseFirstLessonPrompt = courseInstructorProcedure(
  SetCourseFirstLessonPromptInputSchema,
)
  .output(SetCourseFirstLessonPromptOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const coreTable = ctx.coreTable;
    const { courseId, prompt } = input;

    const normalised =
      prompt === null
        ? { reason: 'empty' as const }
        : normaliseFirstLessonPrompt(prompt);
    if ('reason' in normalised && normalised.reason === 'too-long') {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: 'The prompt must be at most 200 characters',
      });
    }

    const patch = coreTable.entities.course.patch({ courseId });
    const { data: course } = await ('text' in normalised
      ? patch.set({ firstLessonPrompt: normalised.text })
      : patch.remove(['firstLessonPrompt'])
    ).go({ response: 'all_new' });

    await refreshInstructorCourseUpdatedAt(
      coreTable,
      courseId,
      course.updatedAt,
    );

    return course;
  });

// What a student needs besides completing the course to get a certificate.
// Like the switch above it only decides what happens from now on: the
// recalculation reacts to the new version and issues certificates to students
// who now qualify, and certificates already issued are never touched. Allowed
// in any course status.
export const setCourseCertificateCriteria = courseInstructorProcedure(
  SetCertificateCriteriaInputSchema,
)
  .output(SetCertificateCriteriaOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const { courseId, requireQuizPass, minUploadScorePercent } = input;

    // Simultaneous saves race on the criteria's version; one that keeps
    // losing changed nothing, so it's a CONFLICT the portal can explain.
    const course = await setCertificateCriteria({
      coreTable: ctx.coreTable,
      courseId,
      criteria: { requireQuizPass, minUploadScorePercent },
    }).catch((error: unknown) => {
      throw error instanceof VersionConflictError
        ? transactionConflict()
        : error;
    });

    await refreshInstructorCourseUpdatedAt(
      ctx.coreTable,
      courseId,
      course.updatedAt,
    );

    return course;
  });

// What the course costs. It only decides what new purchases pay: no order or
// enrolment is read or written, so a student's access never changes with the
// price. `pricedAt` marks when the course last became paid, which the
// paid-course invariants measure free enrolments against: it is set going
// from 0 to non-zero, kept between non-zero amounts and removed going to 0.
// The patch is conditioned on the amount just read, so two edits at once
// can't leave `pricedAt` out of step; the loser retries once from the new
// state. Allowed in any course status.
export const setCoursePrice = courseInstructorProcedure(
  SetCoursePriceInputSchema,
)
  .output(SetCoursePriceOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const coreTable = ctx.coreTable;
    const { courseId, priceAmount, priceCurrency } = input;

    const invalid = validatePrice({
      amount: priceAmount,
      currency: priceCurrency,
    });
    if (invalid) {
      throw new TRPCError({ code: 'BAD_REQUEST', message: invalid });
    }

    // Charging needs a connected Stripe account; going back to free never does.
    if (priceAmount > 0) {
      const connection = await getConnection(coreTable);
      if (connection?.status !== 'active') {
        throw new TRPCError({
          code: 'PRECONDITION_FAILED',
          message: "Payments aren't set up yet; ask an administrator",
        });
      }
    }

    for (let attempt = 0; attempt < 2; attempt++) {
      const current = await getCourseOrThrow(coreTable, courseId);
      const wasFree = current.priceAmount === 0;
      const patch = coreTable.entities.course.patch({ courseId }).set({
        priceAmount,
        priceCurrency,
        ...(priceAmount > 0 &&
          wasFree && { pricedAt: new Date().toISOString() }),
      });
      try {
        const { data: priced } = await (priceAmount === 0
          ? patch.remove(['pricedAt'])
          : patch
        )
          .where((attr, op) => op.eq(attr.priceAmount, current.priceAmount))
          .go({ response: 'all_new' });
        await refreshInstructorCourseUpdatedAt(
          coreTable,
          courseId,
          priced.updatedAt,
        );
        return priced;
      } catch (error) {
        if (!isConditionalCheckFailed(error)) {
          throw error;
        }
      }
    }
    throw courseChanged();
  });

// The course editor's view: the whole curriculum, including hidden and
// archived modules, lessons and content items, and the review state, for
// instructors teaching the course. Students read the course through
// core-api's course.view, which only returns what they may see.
export const viewCourse = courseInstructorProcedure(ViewCourseInputSchema)
  .output(ViewCourseOutputSchema)
  .query(({ ctx, input }) => loadCourseView(ctx.coreTable, input.courseId));
