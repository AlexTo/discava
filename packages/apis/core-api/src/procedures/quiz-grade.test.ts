/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { describe, expect, it } from 'vitest';
import { gradeAttempt } from './quiz.js';

describe('gradeAttempt', () => {
  it.each(['constructor', 'hasOwnProperty', 'toString', '__proto__'])(
    'treats a question id of %s with no answer as unanswered',
    (questionId) => {
      const questions = [
        {
          questionId,
          kind: 'single' as const,
          prompt: '{}',
          options: [
            { optionId: 'a', text: 'A' },
            { optionId: 'b', text: 'B' },
          ],
        },
      ];
      const answerKey = Object.fromEntries([
        [questionId, { correctOptionIds: ['a'] }],
      ]);
      expect(gradeAttempt(questions, answerKey, 50, {})).toEqual({
        correctQuestionIds: [],
        scorePercent: 0,
        passed: false,
      });
    },
  );
});
