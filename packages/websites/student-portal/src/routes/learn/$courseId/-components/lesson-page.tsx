/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Button } from '@discava/common-shadcn/components/ui/button';
import { cn } from '@discava/common-shadcn/lib/utils';
import { Link, useLocation } from '@tanstack/react-router';
import { AlertTriangle, CircleCheck, FileX } from 'lucide-react';
import { Fragment, useEffect, useRef } from 'react';
import type { PlayerItem } from '../../../../hooks/use-course-player';
import { ContentItem, ITEM_TYPES, itemAnchor } from './content-item';
import {
  CompletedWithNew,
  type CoursePlayer,
  CoursePlayerLayout,
} from './course-player';
import { QuestionsSection } from './discussion/questions-section';
import { EnrolledNotice } from './enrolled-notice';
import { useQuizFailed } from './quiz-item';

// Scrolls to an item on this page, at once under reduced motion, and moves
// focus to it.
const goToItem = (anchor: string) => {
  const target = document.getElementById(anchor);
  const reduceMotion = window.matchMedia(
    '(prefers-reduced-motion: reduce)',
  ).matches;
  target?.scrollIntoView({
    behavior: reduceMotion ? 'auto' : 'smooth',
    block: 'start',
  });
  target?.focus({ preventScroll: true });
};

// One item as a step: ✓ done, ⚠ a quiz finished without passing, or the
// item's type. It scrolls to the item on this page.
function Step({
  item,
  index,
  done,
  isNew,
}: {
  item: PlayerItem;
  index: number;
  done: boolean;
  isNew: boolean;
}) {
  const failed = useQuizFailed(item) && done;
  const Icon = failed
    ? AlertTriangle
    : done
      ? CircleCheck
      : ITEM_TYPES[item.type].icon;
  return (
    <li>
      <Link
        to="/learn/$courseId/lesson/$lessonId"
        params={{ courseId: item.courseId, lessonId: item.lessonId }}
        hash={itemAnchor(item.contentItemId)}
        onClick={(event) => {
          // A modified or middle click is left to the browser, which opens
          // the step's address in a new tab or window.
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          ) {
            return;
          }
          event.preventDefault();
          goToItem(itemAnchor(item.contentItemId));
        }}
        className={cn(
          'inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium transition-colors hover:bg-muted/60',
          failed
            ? 'border-amber-500/50 bg-amber-50 text-amber-800 dark:bg-amber-950/30 dark:text-amber-300'
            : done &&
                'border-emerald-500/50 bg-emerald-50 text-emerald-700 dark:bg-emerald-950/30 dark:text-emerald-300',
        )}
      >
        <Icon className="size-3.5" aria-hidden="true" />
        <span className="sr-only">
          Step {index + 1}
          {failed ? ', finished but not passed' : done ? ', done' : ''}
          {isNew ? ', new' : ''}:{' '}
        </span>
        <span className="max-w-40 truncate">{item.title}</span>
        {isNew ? (
          <span aria-hidden="true" className="font-semibold text-primary">
            New
          </span>
        ) : null}
      </Link>
    </li>
  );
}

// The lesson's items as steps. A failed quiz never blocks moving on.
function StepBar({
  items,
  completedItemIds,
  newItemIds,
}: {
  items: PlayerItem[];
  completedItemIds: Set<string>;
  newItemIds: Set<string>;
}) {
  return (
    <nav aria-label="Lesson steps">
      <ol className="flex flex-wrap gap-2">
        {items.map((item, index) => (
          <Step
            key={item.contentItemId}
            item={item}
            index={index}
            done={completedItemIds.has(item.contentItemId)}
            isNew={newItemIds.has(item.contentItemId)}
          />
        ))}
      </ol>
    </nav>
  );
}

function Lesson({
  courseId,
  lessonId,
  player,
  moment,
}: {
  courseId: string;
  lessonId: string;
  player: CoursePlayer;
  moment: LessonMoment;
}) {
  const {
    lessons,
    completedItemIds,
    newItemIds,
    isLessonComplete,
    newItemCount,
    readOnly,
    reviewer,
    course,
    enrolment,
  } = player;
  const index = lessons.findIndex(({ lesson }) => lesson.lessonId === lessonId);

  // The video a search result opens: only a video of this lesson counts.
  const momentItemId = lessons[index]?.lesson.contentItems.find(
    (item) => item.contentItemId === moment.item && item.type === 'video',
  )?.contentItemId;
  const scrolledTo = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!momentItemId || scrolledTo.current === momentItemId) {
      return;
    }
    const target = document.getElementById(itemAnchor(momentItemId));
    if (!target) {
      return;
    }
    scrolledTo.current = momentItemId;
    const reduceMotion = window.matchMedia(
      '(prefers-reduced-motion: reduce)',
    ).matches;
    target.scrollIntoView({
      behavior: reduceMotion ? 'auto' : 'smooth',
      block: 'start',
    });
    target.focus({ preventScroll: true });
  }, [momentItemId]);

  // Opened at a step's address (a new tab, a copied link): the items only
  // exist once the course has loaded, after the browser and the router have
  // looked for the fragment, so go to the item here.
  const hash = useLocation({ select: (location) => location.hash });
  useEffect(() => {
    if (hash.startsWith(itemAnchor(''))) {
      goToItem(hash);
    }
  }, [hash]);

  // Hidden, archived or deleted by the instructor (or never in this course):
  // course.view lists only what a student may see.
  if (index === -1) {
    return (
      <div className="py-16 text-center">
        <FileX className="mx-auto size-8 text-muted-foreground" />
        <h2 className="mt-4 text-xl font-semibold">
          This lesson has been removed by your instructor
        </h2>
        <p className="mt-2 text-sm text-muted-foreground">
          It's no longer part of this course.
        </p>
        <Button className="mt-6" asChild>
          <Link to="/learn/$courseId/home" params={{ courseId }}>
            Back to the course
          </Link>
        </Button>
      </div>
    );
  }

  const { module, moduleIndex, lesson } = lessons[index];
  const previous = lessons[index - 1];
  const next = lessons[index + 1];
  // An assignment lesson is its one item: no steps, no list of content.
  const items =
    lesson.kind === 'assignment'
      ? lesson.contentItems.slice(0, 1)
      : lesson.contentItems;

  // Asked once, in the first shown lesson, of a learner who has not yet
  // answered or dismissed it.
  const firstLessonPrompt =
    course &&
    index === 0 &&
    !readOnly &&
    (enrolment?.status === 'active' || enrolment?.status === 'completed') &&
    !enrolment.firstLessonPromptState
      ? course.firstLessonPrompt
      : undefined;

  return (
    <div className="space-y-8 [overflow-wrap:anywhere]">
      {course ? <EnrolledNotice courseTitle={course.title} /> : null}
      <div className="space-y-3">
        <p className="min-w-0 break-words text-xs font-medium text-muted-foreground">
          Module {moduleIndex + 1}: {module.title}
        </p>
        <h2 className="min-w-0 break-words text-2xl font-semibold">
          {lesson.title}
        </h2>
        {isLessonComplete(lesson) && newItemCount(lesson) > 0 ? (
          <p className="text-sm text-muted-foreground">
            <CompletedWithNew count={newItemCount(lesson)} />
          </p>
        ) : null}
        {lesson.description ? (
          <p className="text-muted-foreground">{lesson.description}</p>
        ) : null}
        {items.length > 1 ? (
          <StepBar
            items={items}
            completedItemIds={completedItemIds}
            newItemIds={newItemIds}
          />
        ) : null}
      </div>

      {items.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          There's nothing in this lesson yet.
        </p>
      ) : (
        items.map((item, itemIndex) => (
          <Fragment key={item.contentItemId}>
            {itemIndex > 0 ? <hr /> : null}
            <ContentItem
              item={item}
              done={completedItemIds.has(item.contentItemId)}
              isNew={newItemIds.has(item.contentItemId)}
              readOnly={readOnly}
              reviewer={reviewer}
              startAt={
                item.contentItemId === momentItemId ? moment.t : undefined
              }
            />
          </Fragment>
        ))
      )}

      <QuestionsSection
        key={lesson.lessonId}
        courseId={courseId}
        moduleId={module.moduleId}
        lessonId={lesson.lessonId}
        readOnly={readOnly}
        reviewer={reviewer}
        firstLessonPrompt={firstLessonPrompt}
      />

      <nav
        aria-label="Lessons"
        className="flex flex-wrap items-center justify-between gap-3 border-t pt-4"
      >
        {previous ? (
          <Button variant="outline" asChild>
            <Link
              to="/learn/$courseId/lesson/$lessonId"
              params={{ courseId, lessonId: previous.lesson.lessonId }}
            >
              Previous lesson
            </Link>
          </Button>
        ) : (
          <span />
        )}
        {next ? (
          <Button asChild>
            <Link
              to="/learn/$courseId/lesson/$lessonId"
              params={{ courseId, lessonId: next.lesson.lessonId }}
            >
              Next lesson
            </Link>
          </Button>
        ) : (
          <Button variant="outline" asChild>
            <Link to="/learn/$courseId/home" params={{ courseId }}>
              Back to the course
            </Link>
          </Button>
        )}
      </nav>
    </div>
  );
}

// The video and second a transcript search result opens (the route's search).
export interface LessonMoment {
  item?: string;
  t?: number;
}

// One lesson of a course: all its items on one scrolling page. With `item`
// and `t` it opens that video at that second.
export function LessonPage({
  courseId,
  lessonId,
  item,
  t,
}: {
  courseId: string;
  lessonId: string;
  item?: string;
  t?: number;
}) {
  return (
    <CoursePlayerLayout
      courseId={courseId}
      activeLessonId={lessonId}
      titleParts={(course) => {
        if (!course) return ['Lesson'];
        const lesson = course.modules
          .flatMap((module) => module.lessons)
          .find((candidate) => candidate.lessonId === lessonId);
        // A lesson the course no longer lists has the course's title only.
        return lesson ? [lesson.title, course.title] : [course.title];
      }}
    >
      {(player) => (
        <Lesson
          courseId={courseId}
          lessonId={lessonId}
          player={player}
          moment={{ item, t }}
        />
      )}
    </CoursePlayerLayout>
  );
}
