/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { CoreTable } from '@discava/core-table';
import { TRPCError } from '@trpc/server';

// A question's stats item is keyed on its id, and ElectroDB lowercases key
// values, so 'q1' and 'Q1' share one item. A new id that differs from a
// current or previously answered one only by letter case would inherit its
// attempts and misses, so it is refused. An id kept exactly is the same
// question.
export const requireNoCaseOnlyQuestionIdReuse = async (
  coreTable: CoreTable,
  {
    courseId,
    contentItemId,
    existingQuestionIds,
    questionIds,
  }: {
    courseId: string;
    contentItemId: string;
    existingQuestionIds: string[];
    questionIds: string[];
  },
) => {
  const kept = new Set(existingQuestionIds);
  const folded = new Set(existingQuestionIds.map((id) => id.toLowerCase()));
  const clash = (questionId: string) =>
    new TRPCError({
      code: 'BAD_REQUEST',
      message: `questionId '${questionId}' matches a current or earlier question id ignoring letter case; use a different id`,
    });
  for (const questionId of questionIds) {
    if (kept.has(questionId)) {
      continue;
    }
    if (folded.has(questionId.toLowerCase())) {
      throw clash(questionId);
    }
    const { data: stats } = await coreTable.entities.quizQuestionStats
      .get({ courseId, contentItemId, questionId })
      .go();
    if (stats && stats.questionId !== questionId) {
      throw clash(questionId);
    }
  }
};
