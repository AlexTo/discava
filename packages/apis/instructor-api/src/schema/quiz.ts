/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { isValidTiptapDocument } from '@discava/common-tiptap';
import { z } from 'zod';

export const MAX_QUIZ_QUESTIONS = 50;
export const MIN_QUESTION_OPTIONS = 2;
export const MAX_QUESTION_OPTIONS = 10;
export const MAX_VIDEO_QUESTIONS = 20;
// As core-table's VIDEO_POSITION_MAX_SECONDS.
const MAX_AT_SECONDS = 86_400;

// A DynamoDB item is capped at 400 KB. The questions and answer key are the
// bulk of a quiz item, so their combined JSON size is bounded well under it.
export const MAX_QUIZ_CONTENT_BYTES = 300 * 1024;

// A Tiptap document, stored as a JSON string like a text item's body, that
// conforms to the editor's schema (@discava/common-tiptap), maths included.
const TiptapJsonSchema = z
  .string()
  .max(20_000)
  .refine(isValidTiptapDocument, 'must be a valid Tiptap JSON document');

// Ids are keys of plain objects (the answer key, a student's answers), so they
// are limited to a safe character set, and a leading letter or digit rules out
// `__proto__`. Names that Object.prototype also has are refused by name.
const OBJECT_PROTOTYPE_NAMES = new Set(
  Object.getOwnPropertyNames(Object.prototype),
);
const QuizIdSchema = z
  .string()
  .min(1)
  .max(128)
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
    'must be letters, digits, "_" or "-", starting with a letter or digit',
  )
  .refine((id) => !OBJECT_PROTOTYPE_NAMES.has(id), 'is a reserved name');

export const QuizQuestionKindSchema = z.enum(['single', 'multiple']);

export const QuizOptionSchema = z.object({
  optionId: QuizIdSchema,
  text: z.string().trim().min(1).max(500),
});

export const QuizQuestionSchema = z.object({
  questionId: QuizIdSchema,
  kind: QuizQuestionKindSchema,
  prompt: TiptapJsonSchema,
  options: z
    .array(QuizOptionSchema)
    .min(MIN_QUESTION_OPTIONS)
    .max(MAX_QUESTION_OPTIONS),
});

export type IQuizQuestion = z.output<typeof QuizQuestionSchema>;

// What the editor sends for one video question.
export const VideoQuestionInputSchema = QuizQuestionSchema.extend({
  // Whole seconds from the start; null asks it when the video ends.
  atSeconds: z.number().int().min(0).max(MAX_AT_SECONDS).nullable(),
});

// What is stored and returned: the server adds the hash of what a student
// sees of this question (questionId, kind, prompt, options; not atSeconds).
export const VideoQuestionSchema = VideoQuestionInputSchema.extend({
  contentHash: z.string(),
});

export type IVideoQuestionInput = z.output<typeof VideoQuestionInputSchema>;
export type IVideoQuestion = z.output<typeof VideoQuestionSchema>;

export const QuizAnswerKeyEntrySchema = z.object({
  correctOptionIds: z.array(z.string().min(1)),
  explanation: TiptapJsonSchema.optional(),
});

export const QuizAnswerKeySchema = z.record(
  z.string(),
  QuizAnswerKeyEntrySchema,
);

export type IQuizAnswerKey = z.output<typeof QuizAnswerKeySchema>;

export const QuizSettingsSchema = z.object({
  passMarkPercent: z.number().int().min(0).max(100),
  // null = unlimited
  attemptsAllowed: z.number().int().min(1).nullable(),
  shuffleOptions: z.boolean(),
  revealAnswers: z
    .enum(['after_each_attempt', 'after_final_attempt', 'never'])
    .default('after_each_attempt'),
});

export type IQuizSettings = z.output<typeof QuizSettingsSchema>;

// The part of a quiz an instructor edits as one document: the questions, the
// key that grades them, and the settings. Input schemas spread this shape and
// apply `refineQuizDefinition`, so create and update enforce the same
// cross-field rules.
export const quizDefinitionShape = {
  questions: z.array(QuizQuestionSchema).min(1).max(MAX_QUIZ_QUESTIONS),
  answerKey: QuizAnswerKeySchema,
  settings: QuizSettingsSchema,
};

export type IQuizDefinition = z.output<
  ReturnType<typeof z.object<typeof quizDefinitionShape>>
>;

export const refineQuizDefinition = (
  {
    questions,
    answerKey,
    settings,
  }: {
    questions: IQuizQuestion[] | IVideoQuestionInput[];
    answerKey: IQuizAnswerKey;
    // Absent for a video's questions, which have no settings.
    settings?: IQuizSettings;
  },
  ctx: z.RefinementCtx,
) => {
  const issue = (message: string, path: (string | number)[]) =>
    ctx.addIssue({ code: 'custom', message, path });

  // With unlimited attempts there is no last attempt, so the answers would
  // never be shown.
  if (
    settings?.attemptsAllowed === null &&
    settings.revealAnswers === 'after_final_attempt'
  ) {
    issue(
      'unlimited attempts never reach a last attempt; show the answers after each attempt or limit the attempts',
      ['settings', 'revealAnswers'],
    );
  }

  const questionIds = new Set<string>();
  const foldedQuestionIds = new Set<string>();
  questions.forEach((question, questionIndex) => {
    const questionPath = ['questions', questionIndex];
    // Case-insensitive: the quizQuestionStats sort key is lowercased by
    // ElectroDB, so 'q1' and 'Q1' would share one stats item.
    const foldedId = question.questionId.toLowerCase();
    if (foldedQuestionIds.has(foldedId)) {
      issue('questionId must be unique, ignoring letter case', [
        ...questionPath,
        'questionId',
      ]);
    }
    foldedQuestionIds.add(foldedId);
    questionIds.add(question.questionId);

    const optionIds = new Set<string>();
    question.options.forEach((option, optionIndex) => {
      if (optionIds.has(option.optionId)) {
        issue('optionId must be unique within a question', [
          ...questionPath,
          'options',
          optionIndex,
          'optionId',
        ]);
      }
      optionIds.add(option.optionId);
    });

    const entry = Object.hasOwn(answerKey, question.questionId)
      ? answerKey[question.questionId]
      : undefined;
    if (!entry) {
      issue('every question needs an answer key entry', [
        'answerKey',
        question.questionId,
      ]);
      return;
    }
    const correct = entry.correctOptionIds;
    const keyPath = ['answerKey', question.questionId, 'correctOptionIds'];
    if (new Set(correct).size !== correct.length) {
      issue('correctOptionIds must not repeat an option', keyPath);
    }
    if (correct.some((optionId) => !optionIds.has(optionId))) {
      issue('correctOptionIds must be options of the question', keyPath);
    }
    if (question.kind === 'single' && correct.length !== 1) {
      issue('a single choice question has exactly 1 correct option', keyPath);
    }
    if (question.kind === 'multiple' && correct.length < 1) {
      issue(
        'a multiple choice question has at least 1 correct option',
        keyPath,
      );
    }
  });

  for (const questionId of Object.keys(answerKey)) {
    if (!questionIds.has(questionId)) {
      issue('answer key entry for an unknown question', [
        'answerKey',
        questionId,
      ]);
    }
  }

  if (
    Buffer.byteLength(JSON.stringify({ questions, answerKey })) >
    MAX_QUIZ_CONTENT_BYTES
  ) {
    issue('the quiz is too large', []);
  }
};
