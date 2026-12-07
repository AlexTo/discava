/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { focusFirstInvalid } from '@discava/common-shadcn/lib/focus-first-invalid';
import { move } from '@dnd-kit/helpers';
import type { DragEndEvent } from '@dnd-kit/react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useInstructorApi } from '../../../../../../../api';
import {
  fromQuizItem,
  hasErrors,
  newQuestion,
  newQuiz,
  type QuestionState,
  type QuizItem,
  type QuizState,
  toQuizInput,
  validateQuiz,
} from './quiz-form';

// What the save bar shows of a failed save.
export type SaveError = { message: string; data?: { code?: string } | null };

// The element id a contents link scrolls to.
export const sectionId = (target: string) => `quiz-section-${target}`;

// The id of a question's expand/collapse control, which takes focus when a
// neighbouring question is removed.
export const questionHeaderId = (questionId: string) =>
  `quiz-question-header-${questionId}`;

// The builder's state: the quiz being edited, what is saved, the save and
// conflict mutations, the unsaved-changes guard and scroll-to.
export function useQuizBuilderState({
  courseId,
  moduleId,
  lessonId,
  contentItemId,
  quiz: existing,
  readOnly,
  onDirtyChange,
  onCreated,
  onAssignmentCreated,
}: {
  courseId: string;
  moduleId: string;
  // Absent for a new quiz assignment, whose lesson doesn't exist yet.
  lessonId?: string;
  contentItemId?: string;
  quiz?: QuizItem;
  readOnly: boolean;
  onDirtyChange?: (dirty: boolean) => void;
  onCreated?: (contentItemId: string) => void;
  // Saving creates a quiz assignment in the module (its lesson and quiz
  // together) instead of a quiz in a lesson; called once it's saved.
  onAssignmentCreated?: () => void;
}) {
  const { course, contentItem, lesson: lessonApi } = useInstructorApi();
  const queryClient = useQueryClient();
  const initial = useMemo(
    () => (existing ? fromQuizItem(existing) : newQuiz()),
    [existing],
  );
  const [quiz, setQuiz] = useState<QuizState>(initial);
  const [saved, setSaved] = useState<QuizState>(initial);
  // A new quiz has neither until its first save creates it.
  const [savedId, setSavedId] = useState(contentItemId);
  const [version, setVersion] = useState(existing?.quizVersion);
  const [expanded, setExpanded] = useState<string | undefined>(
    initial.questions[0]?.questionId,
  );
  const [showProblems, setShowProblems] = useState(false);
  // The builder's root, where the first problem's field is looked for.
  const rootRef = useRef<HTMLDivElement>(null);
  // The question (or 'settings') to scroll to once it has rendered open.
  const [scrollTarget, setScrollTarget] = useState<string>();
  const [justSaved, setJustSaved] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const createQuiz = useMutation(contentItem.createQuiz.mutationOptions());
  const updateQuiz = useMutation(contentItem.updateQuiz.mutationOptions());
  const createAssignment = useMutation(
    lessonApi.createQuizAssignment.mutationOptions(),
  );
  const saving =
    createQuiz.isPending || updateQuiz.isPending || createAssignment.isPending;
  const saveError: SaveError | null =
    createQuiz.error ?? updateQuiz.error ?? createAssignment.error;

  const errors = validateQuiz(quiz);
  const dirty = JSON.stringify(quiz) !== JSON.stringify(saved);

  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);

  useEffect(() => {
    if (!scrollTarget) {
      return;
    }
    document
      .getElementById(sectionId(scrollTarget))
      // jsdom has no scrollIntoView.
      ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' });
    setScrollTarget(undefined);
  }, [scrollTarget]);

  // Opens a question (collapsing the open one) and scrolls to it.
  const jumpTo = (questionId: string) => {
    setExpanded(questionId);
    setScrollTarget(questionId);
  };

  const change = (next: Partial<QuizState>) => {
    setJustSaved(false);
    setQuiz((current) => ({ ...current, ...next }));
  };
  const changeSettings = (next: Partial<QuizState['settings']>) =>
    change({ settings: { ...quiz.settings, ...next } });
  const changeQuestion = (question: QuestionState) =>
    change({
      questions: quiz.questions.map((current) =>
        current.questionId === question.questionId ? question : current,
      ),
    });

  // Shows what needs fixing first, as saving does: a preview of an
  // incomplete quiz (no correct option, an empty prompt) can't be answered.
  const showProblemsFirst = () => {
    setShowProblems(true);
    const firstWithProblems = quiz.questions.find(
      ({ questionId }) => errors.questions[questionId],
    );
    if (firstWithProblems) {
      setExpanded(firstWithProblems.questionId);
    }
    // The title comes first on the page, then the questions in order.
    focusFirstInvalid(rootRef.current);
  };

  const preview = () => {
    if (hasErrors(errors)) {
      showProblemsFirst();
      return;
    }
    setPreviewOpen(true);
  };

  const save = async () => {
    createQuiz.reset();
    updateQuiz.reset();
    createAssignment.reset();
    if (hasErrors(errors)) {
      showProblemsFirst();
      return;
    }
    const input = toQuizInput(quiz);
    try {
      if (onAssignmentCreated) {
        await createAssignment.mutateAsync({ courseId, moduleId, ...input });
        setSaved(quiz);
        void queryClient.invalidateQueries({
          queryKey: course.view.queryKey({ courseId }),
        });
        onAssignmentCreated();
        return;
      }
      if (lessonId === undefined) {
        return;
      }
      const result =
        savedId === undefined || version === undefined
          ? await createQuiz.mutateAsync({
              courseId,
              moduleId,
              lessonId,
              ...input,
            })
          : await updateQuiz.mutateAsync({
              courseId,
              moduleId,
              lessonId,
              contentItemId: savedId,
              quizVersion: version,
              ...input,
              // Sent even when empty: absent means keep the old one.
              description: quiz.description.trim(),
            });
      // Once created, later saves update it.
      if (savedId === undefined) {
        onCreated?.(result.contentItemId);
      }
      setSavedId(result.contentItemId);
      setVersion(result.quizVersion);
      setSaved(quiz);
      setJustSaved(true);
      void queryClient.invalidateQueries({
        queryKey: course.view.queryKey({ courseId }),
      });
    } catch {
      // Shown below.
    }
  };

  const onDragEnd = (event: DragEndEvent) => {
    if (event.canceled) {
      return;
    }
    const ids = quiz.questions.map(({ questionId }) => questionId);
    const next = move(ids, event);
    change({
      questions: next.flatMap(
        (id) =>
          quiz.questions.find(({ questionId }) => questionId === id) ?? [],
      ),
    });
  };

  const addQuestion = () => {
    const question = newQuestion();
    change({ questions: [...quiz.questions, question] });
    jumpTo(question.questionId);
  };

  const removeQuestion = (questionId: string) => {
    const index = quiz.questions.findIndex(
      (current) => current.questionId === questionId,
    );
    const remaining = quiz.questions.filter(
      (current) => current.questionId !== questionId,
    );
    change({ questions: remaining });
    // Focus the question that took its place, else the one before it.
    const neighbour = remaining[index] ?? remaining[index - 1];
    if (neighbour) {
      setTimeout(() =>
        document
          .getElementById(questionHeaderId(neighbour.questionId))
          ?.focus(),
      );
    }
  };

  const toggleQuestion = (questionId: string) =>
    setExpanded((current) => (current === questionId ? undefined : questionId));

  return {
    rootRef,
    quiz,
    errors,
    dirty,
    expanded,
    showProblems,
    justSaved,
    previewOpen,
    setPreviewOpen,
    saving,
    saveError,
    setScrollTarget,
    jumpTo,
    change,
    changeSettings,
    changeQuestion,
    addQuestion,
    removeQuestion,
    toggleQuestion,
    preview,
    save,
    onDragEnd,
  };
}
