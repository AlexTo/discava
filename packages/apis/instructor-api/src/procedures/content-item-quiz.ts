/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { TRPCError } from '@trpc/server';
import { v7 as uuidv7 } from 'uuid';
import { writeUnderActiveAncestors } from '../helpers/ancestor-writes.js';
import { asContentItemOutput } from '../helpers/content-item.js';
import { getCourseOrThrow } from '../helpers/course-access.js';
import {
  initialVisibilityFields,
  requireAncestorsNotArchived,
  requireNotArchived,
  requireOrdinaryLesson,
} from '../helpers/curriculum-guards.js';
import { writeAtEnd } from '../helpers/order.js';
import { hashQuizQuestions } from '../helpers/quiz-hash.js';
import { requireNoCaseOnlyQuestionIdReuse } from '../helpers/quiz-question-ids.js';
import { courseInstructorProcedure } from '../init.js';
import {
  CreateContentItemQuizInputSchema,
  CreateContentItemQuizOutputSchema,
  type ICreateContentItemQuizOutput,
  type IUpdateContentItemQuizOutput,
  UpdateContentItemQuizInputSchema,
  UpdateContentItemQuizOutputSchema,
} from '../schema/index.js';

export const createContentItemQuiz = courseInstructorProcedure(
  CreateContentItemQuizInputSchema,
)
  .output(CreateContentItemQuizOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const coreTable = ctx.coreTable;
    const {
      courseId,
      moduleId,
      lessonId,
      title,
      description,
      questions,
      answerKey,
      settings,
    } = input;

    const { data: lesson } = await coreTable.entities.lesson
      .get({ courseId, moduleId, lessonId })
      .go();
    if (!lesson) {
      throw new TRPCError({ code: 'NOT_FOUND' });
    }
    requireNotArchived(
      lesson,
      'Restore the lesson before adding content to it',
    );
    requireOrdinaryLesson(lesson);
    await requireAncestorsNotArchived(coreTable, { courseId, moduleId });
    const course = await getCourseOrThrow(coreTable, courseId);

    const contentItemId = uuidv7();

    // Appended to the lesson, as text items are, in the same transaction as
    // checks that the module and lesson are still there and not archived.
    const key = { courseId, moduleId, lessonId, contentItemId };
    await writeAtEnd(coreTable, key, (entities, order) => [
      entities.contentItem
        .create({
          ...key,
          type: 'quiz',
          title,
          description,
          questions,
          answerKey,
          settings,
          quizVersion: 1,
          questionsHash: hashQuizQuestions(questions),
          order,
          ...initialVisibilityFields(course),
        })
        .commit(),
    ]);

    // Transactions don't return the written attributes.
    const { data: contentItem } = await coreTable.entities.contentItem
      .get(key)
      .go();
    return asContentItemOutput<ICreateContentItemQuizOutput>(contentItem);
  });

export const updateContentItemQuiz = courseInstructorProcedure(
  UpdateContentItemQuizInputSchema,
)
  .output(UpdateContentItemQuizOutputSchema)
  .mutation(async ({ ctx, input }) => {
    const coreTable = ctx.coreTable;
    const {
      courseId,
      moduleId,
      lessonId,
      contentItemId,
      quizVersion,
      title,
      description,
      questions,
      answerKey,
      settings,
    } = input;

    const { data: existing } = await coreTable.entities.contentItem
      .get({ courseId, moduleId, lessonId, contentItemId })
      .go();
    if (!existing) {
      throw new TRPCError({ code: 'NOT_FOUND' });
    }
    if (existing.type !== 'quiz') {
      throw new TRPCError({
        code: 'BAD_REQUEST',
        message: `Content item is type '${existing.type}', not 'quiz'`,
      });
    }
    requireNotArchived(existing, 'Restore the content item before editing it');
    await requireAncestorsNotArchived(coreTable, {
      courseId,
      moduleId,
      lessonId,
    });

    const key = { courseId, moduleId, lessonId, contentItemId };
    const staleVersion = () =>
      new TRPCError({
        code: 'CONFLICT',
        message:
          'The quiz was modified by another request; reload it and retry',
      });
    if (existing.quizVersion !== quizVersion) {
      throw staleVersion();
    }

    await requireNoCaseOnlyQuestionIdReuse(coreTable, {
      courseId,
      contentItemId,
      existingQuestionIds: (existing.questions ?? []).map(
        (q: { questionId: string }) => q.questionId,
      ),
      questionIds: questions.map((q) => q.questionId),
    });

    // An assignment's title is its lesson's, so a title edit in the quiz
    // builder is written to the lesson too (#1447), when it changes it.
    const { data: lesson } = await coreTable.entities.lesson
      .get({ courseId, moduleId, lessonId })
      .go();
    const renameLesson =
      title !== undefined &&
      lesson?.kind === 'assignment' &&
      lesson.title !== title;

    // One transaction: the module and lesson still active, the item itself
    // not archived, and the quiz still at the version the client loaded, so
    // a stale editor can't overwrite a newer save and `quizVersion` counts
    // every save exactly once. A transaction can't hold two operations on one
    // item, so when the lesson is patched its active check moves into the
    // patch's condition and the lesson is left out of the ancestors.
    await writeUnderActiveAncestors(
      coreTable,
      renameLesson ? { courseId, moduleId } : key,
      (entities) => [
        entities.contentItem
          .patch(key)
          .set({
            ...(title !== undefined && { title }),
            ...(description !== undefined && { description }),
            questions,
            answerKey,
            settings,
            quizVersion: quizVersion + 1,
            questionsHash: hashQuizQuestions(questions),
          })
          .where(
            (attr, op) =>
              `${op.notExists(attr.archivedAt)} AND ${op.eq(attr.quizVersion, quizVersion)}`,
          )
          .commit(),
        ...(renameLesson
          ? [
              entities.lesson
                .patch({ courseId, moduleId, lessonId })
                .set({ title })
                .where((attr, op) => op.notExists(attr.archivedAt))
                .commit(),
            ]
          : []),
      ],
      async () => {
        if (renameLesson) {
          await requireAncestorsNotArchived(coreTable, key);
        }
        const { data: current } = await coreTable.entities.contentItem
          .get(key)
          .go();
        if (!current) {
          throw new TRPCError({ code: 'NOT_FOUND' });
        }
        requireNotArchived(
          current,
          'Restore the content item before editing it',
        );
        throw staleVersion();
      },
    );

    // Transactions don't return the written attributes.
    const { data: contentItem } = await coreTable.entities.contentItem
      .get(key)
      .go();
    return asContentItemOutput<IUpdateContentItemQuizOutput>(contentItem);
  });
