/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { isDeepStrictEqual } from 'node:util';
import type { createCoreTableService } from '../service.js';
import { filterEffectivelyVisible } from './curriculum.js';
import { CourseOutlineTooLargeError } from './errors.js';

type CoreTable = Awaited<ReturnType<typeof createCoreTableService>>;

export interface OutlineLesson {
  lessonId: string;
  title: string;
  itemIds: string[];
}

export interface OutlineModule {
  moduleId: string;
  title: string;
  lessons: OutlineLesson[];
}

export interface CourseOutline {
  courseId: string;
  modules: OutlineModule[];
  builtAt: string;
}

interface Shown {
  visibility: 'hidden' | 'visible';
  archivedAt?: string;
  order: number;
}

export interface OutlineCurriculum {
  modules: (Shown & { moduleId: string; title: string })[];
  lessons: (Shown & { moduleId: string; lessonId: string; title: string })[];
  contentItems: (Shown & { lessonId: string; contentItemId: string })[];
}

// The most an outline may weigh once encoded. DynamoDB's limit is 400 KB per
// item; the rest is left for the key, `courseId` and `builtAt`.
export const COURSE_OUTLINE_MAX_BYTES = 380 * 1024;

// The most rounds a rebuild runs before giving up.
const MAX_ROUNDS = 3;

const byOrder = <T extends { order: number }>(a: T, b: T) => a.order - b.order;

// What learners can see of a course, in course order: modules, their lessons
// and each lesson's items, with hidden and archived records and their
// descendants left out. A visible lesson with no visible items stays, and so
// does a visible module with no visible lessons. Deterministic for a given
// curriculum, so two builds compare with deep equality.
export const buildCourseOutline = (
  curriculum: OutlineCurriculum,
): OutlineModule[] => {
  const visible = filterEffectivelyVisible(curriculum);
  return visible.modules
    .slice()
    .sort(byOrder)
    .map((module) => ({
      moduleId: module.moduleId,
      title: module.title,
      lessons: visible.lessons
        .filter((lesson) => lesson.moduleId === module.moduleId)
        .sort(byOrder)
        .map((lesson) => ({
          lessonId: lesson.lessonId,
          title: lesson.title,
          itemIds: visible.contentItems
            .filter((item) => item.lessonId === lesson.lessonId)
            .sort(byOrder)
            .map((item) => item.contentItemId),
        })),
    }));
};

export interface NextLesson {
  lessonId: string;
  title: string;
  moduleTitle: string;
  moduleIndex: number;
}

// The first lesson, in course order, the student hasn't completed. A lesson
// with no items is skipped: it has nothing to complete, and progress
// recalculation never writes a record for it.
export const nextLessonFrom = (
  outline: { modules: OutlineModule[] },
  completedLessonIds: ReadonlySet<string>,
): NextLesson | null => {
  for (const [moduleIndex, module] of outline.modules.entries()) {
    const lesson = module.lessons.find(
      ({ lessonId, itemIds }) =>
        itemIds.length > 0 && !completedLessonIds.has(lessonId),
    );
    if (lesson) {
      return {
        lessonId: lesson.lessonId,
        title: lesson.title,
        moduleTitle: module.title,
        moduleIndex,
      };
    }
  }
  return null;
};

// Visible items, in lessons the student completed, that they haven't
// completed. Completions of items that are now hidden are ignored.
export const newItemCountFrom = (
  outline: { modules: OutlineModule[] },
  completedLessonIds: ReadonlySet<string>,
  completedItemIds: ReadonlySet<string>,
): number =>
  outline.modules
    .flatMap(({ lessons }) => lessons)
    .filter(({ lessonId }) => completedLessonIds.has(lessonId))
    .flatMap(({ itemIds }) => itemIds)
    .filter((itemId) => !completedItemIds.has(itemId)).length;

// Whether any lesson of the outline is completed: only then is a read of the
// student's item completions worth making.
export const hasCompletedLesson = (
  outline: { modules: OutlineModule[] },
  completedLessonIds: ReadonlySet<string>,
): boolean =>
  outline.modules.some(({ lessons }) =>
    lessons.some(({ lessonId }) => completedLessonIds.has(lessonId)),
  );

// The curriculum as the outline needs it, or undefined when the course is
// gone. Consistent reads, every page, projected to the outline's attributes
// (a read is billed by the size of the stored item, but the response stays
// small).
const readCurriculum = async (
  coreTable: CoreTable,
  courseId: string,
): Promise<OutlineCurriculum | undefined> => {
  const { entities } = coreTable;
  const shown = ['visibility', 'archivedAt', 'order'] as const;
  const [{ data: course }, modules, lessons, contentItems] = await Promise.all([
    entities.course.get({ courseId }).go({ consistent: true }),
    entities.module.query
      .primary({ courseId })
      .go({
        pages: 'all',
        consistent: true,
        attributes: ['moduleId', 'title', ...shown],
      })
      .then(({ data }) => data),
    entities.lesson.query
      .primary({ courseId })
      .go({
        pages: 'all',
        consistent: true,
        attributes: ['moduleId', 'lessonId', 'title', ...shown],
      })
      .then(({ data }) => data),
    entities.contentItem.query
      .primary({ courseId })
      .go({
        pages: 'all',
        consistent: true,
        attributes: ['lessonId', 'contentItemId', ...shown],
      })
      .then(({ data }) => data),
  ]);
  return course ? { modules, lessons, contentItems } : undefined;
};

/**
 * Brings a course's stored outline in line with its curriculum; the only
 * writer of `courseOutline`. It deletes the outline when the course doesn't
 * exist, and writes nothing when the outline is already right.
 *
 * Another rebuild of the same course may run at once, and the one that read
 * the older curriculum may write last. So after each write it reads the
 * curriculum again and, if what that builds differs from what it wrote, runs
 * another round. After 3 rounds it throws, so the caller's message is retried.
 *
 * Throws CourseOutlineTooLargeError when the outline can't fit in a record.
 */
export const rebuildCourseOutline = async (
  coreTable: CoreTable,
  courseId: string,
  { now = () => new Date() }: { now?: () => Date } = {},
): Promise<void> => {
  const { courseOutline } = coreTable.entities;
  const build = async (): Promise<OutlineModule[] | undefined> => {
    const curriculum = await readCurriculum(coreTable, courseId);
    return curriculum && buildCourseOutline(curriculum);
  };

  let built = await build();
  for (let round = 0; round < MAX_ROUNDS; round++) {
    if (!built) {
      await courseOutline.delete({ courseId }).go();
      return;
    }
    const bytes = Buffer.byteLength(JSON.stringify(built));
    if (bytes > COURSE_OUTLINE_MAX_BYTES) {
      throw new CourseOutlineTooLargeError(courseId, bytes);
    }
    const { data: stored } = await courseOutline
      .get({ courseId })
      .go({ consistent: true });
    if (stored && isDeepStrictEqual(stored.modules, built)) {
      return;
    }
    await courseOutline
      .put({ courseId, modules: built, builtAt: now().toISOString() })
      .go();
    const next = await build();
    if (isDeepStrictEqual(next, built)) {
      return;
    }
    built = next;
  }
  throw new Error(
    `The outline of course ${courseId} kept changing; gave up after ${MAX_ROUNDS} rounds`,
  );
};
