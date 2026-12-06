/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

// What each source record adds to a course's analytics aggregates (see
// specs/20261115-210425-instructor-dashboard/data-model.md). Everything that
// decides a figure is here, in one table of contributions, and used by three
// callers that must agree: the stream handler (a record's change), the
// rebuild (the sum over a course's records) and the
// `analytics-matches-records` invariant (the same sum, compared to what is
// stored). All pure.
//
// An enrolment contributes its status counts, and also whether the learner has
// started (`activated`: it has `lastActivityAt`) and what they did with the
// first-lesson prompt (`promptAnswered`, `promptDismissed`; see
// specs/_archive/20261120-154551-first-lesson-start/data-model.md).

export type AggregateKind =
  | 'courseStats'
  | 'periodStats'
  | 'lessonStats'
  | 'quizQuestionStats'
  | 'quizScoreStats';

/** An amount to add to one counter of one aggregate item. */
export interface Delta {
  kind: AggregateKind;
  courseId: string;
  /**
   * The item's sort key part: `SUMMARY`, `DAY#<yyyy-mm-dd>`, `WEEK#...`,
   * `LESSON#<lessonId>`, `QUIZ#<contentItemId>#Q#<questionId>` or
   * `QUIZ#<contentItemId>#SCORES`.
   */
  sk: string;
  attribute: string;
  amount: number;
}

/**
 * A learner active in a day or week. Counted once however many records they
 * leave in it, and never taken back, so activity is historical.
 */
export interface Member {
  courseId: string;
  /** `DAY#<yyyy-mm-dd>` or `WEEK#<yyyy>-W<ww>`. */
  period: string;
  userId: string;
}

export interface Contributions {
  counts: Delta[];
  members: Member[];
}

type Image = Record<string, unknown> | undefined;

const NONE: Contributions = { counts: [], members: [] };

/** `yyyy-mm-dd` of an instant, in UTC; undefined when it isn't one. */
const utcDay = (instant: unknown): string | undefined => {
  if (typeof instant !== 'string') {
    return undefined;
  }
  const time = new Date(instant);
  return Number.isNaN(time.getTime())
    ? undefined
    : time.toISOString().slice(0, 10);
};

/** `DAY#<yyyy-mm-dd>` of an instant (UTC); undefined when it isn't one. */
export const dayKey = (instant: string): string | undefined => {
  const day = utcDay(instant);
  return day && `DAY#${day}`;
};

/**
 * `WEEK#<yyyy>-W<ww>` of an instant: its ISO 8601 week, Monday to Sunday in
 * UTC, numbered by the year that holds the week's Thursday.
 */
export const weekKey = (instant: string): string | undefined => {
  const day = utcDay(instant);
  if (!day) {
    return undefined;
  }
  const date = new Date(`${day}T00:00:00.000Z`);
  // Move to the Thursday of this week (Monday is 1, Sunday is 7).
  date.setUTCDate(date.getUTCDate() + 4 - (date.getUTCDay() || 7));
  const year = date.getUTCFullYear();
  const yearStart = Date.UTC(year, 0, 1);
  const week = Math.ceil(((date.getTime() - yearStart) / 86_400_000 + 1) / 7);
  return `WEEK#${year}-W${String(week).padStart(2, '0')}`;
};

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined;

/** The number of score bands of a quiz: 0-9 up to 90-100. */
export const SCORE_BANDS = 10;

/** The band (0 to 9) a best score falls in; 100 is in the last. */
const scoreBand = (score: number) =>
  Math.min(SCORE_BANDS - 1, Math.floor(score / SCORE_BANDS));

/** The sort key of a quiz question's item. */
export const questionStatsSk = (contentItemId: string, questionId: string) =>
  `QUIZ#${contentItemId}#Q#${questionId}`;

/** The sort key of a quiz's score distribution item. */
export const scoreStatsSk = (contentItemId: string) =>
  `QUIZ#${contentItemId}#SCORES`;

// Each answered question is an attempt at it, and a miss when the attempt
// graded it incorrect; a question left unanswered isn't in `answers`.
const questionCounts = (image: Record<string, unknown>): Delta[] => {
  const courseId = text(image.courseId);
  const contentItemId = text(image.contentItemId);
  const { answers, correctQuestionIds } = image;
  if (
    !courseId ||
    !contentItemId ||
    typeof answers !== 'object' ||
    answers === null ||
    !Array.isArray(correctQuestionIds)
  ) {
    return [];
  }
  const correct = new Set<unknown>(correctQuestionIds);
  return Object.keys(answers).flatMap((questionId) => {
    const delta = (attribute: string): Delta => ({
      kind: 'quizQuestionStats',
      courseId,
      sk: questionStatsSk(contentItemId, questionId),
      attribute,
      amount: 1,
    });
    return correct.has(questionId)
      ? [delta('attempts')]
      : [delta('attempts'), delta('misses')];
  });
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

// A video answer sheet's entries, each with the question it answers. An
// entry is added once and never changed, so a sheet with one more entry
// contributes exactly that entry's counts.
const sheetEntries = (image: Record<string, unknown>) =>
  isRecord(image.answers)
    ? Object.entries(image.answers).flatMap(([questionId, entry]) =>
        isRecord(entry) ? [{ questionId, entry }] : [],
      )
    : [];

// Each answered question is an attempt at it, and a miss when the recorded
// answer was incorrect.
const sheetCounts = (image: Record<string, unknown>): Delta[] => {
  const courseId = text(image.courseId);
  const contentItemId = text(image.contentItemId);
  if (!courseId || !contentItemId) {
    return [];
  }
  return sheetEntries(image).flatMap(({ questionId, entry }) => {
    const delta = (attribute: string): Delta => ({
      kind: 'quizQuestionStats',
      courseId,
      sk: questionStatsSk(contentItemId, questionId),
      attribute,
      amount: 1,
    });
    return entry.correct === false
      ? [delta('attempts'), delta('misses')]
      : [delta('attempts')];
  });
};

const scoreCounts = (image: Record<string, unknown>): Delta[] => {
  const courseId = text(image.courseId);
  const contentItemId = text(image.contentItemId);
  const { bestScore } = image;
  if (
    !courseId ||
    !contentItemId ||
    typeof bestScore !== 'number' ||
    !(bestScore >= 0)
  ) {
    return [];
  }
  return [
    {
      kind: 'quizScoreStats',
      courseId,
      sk: scoreStatsSk(contentItemId),
      attribute: `band${scoreBand(bestScore)}`,
      amount: 1,
    },
  ];
};

const memberContributions = (
  courseId: unknown,
  userId: unknown,
  instant: unknown,
): Contributions => {
  const course = text(courseId);
  const user = text(userId);
  const at = text(instant);
  const periods = at && [dayKey(at), weekKey(at)];
  if (!course || !user || !periods) {
    return NONE;
  }
  return {
    counts: [],
    members: periods
      .filter((period): period is string => period !== undefined)
      .map((period) => ({ courseId: course, period, userId: user })),
  };
};

/**
 * What one record, in the state `image` shows, contributes. A record of an
 * entity with no contribution, or with no image (it didn't exist), gives
 * nothing.
 */
export const contributions = (entity: string, image: Image): Contributions => {
  if (!image) {
    return NONE;
  }
  switch (entity) {
    case 'enrolment': {
      const courseId = text(image.courseId);
      if (!courseId) {
        return NONE;
      }
      const at = text(image.createdAt);
      const day = at && dayKey(at);
      const delta = (sk: string, attribute: string): Delta => ({
        kind: sk === 'SUMMARY' ? 'courseStats' : 'periodStats',
        courseId,
        sk,
        attribute,
        amount: 1,
      });
      return {
        counts: [
          delta('SUMMARY', 'enrolments'),
          ...(image.status === 'completed'
            ? [delta('SUMMARY', 'completed')]
            : []),
          ...(image.status === 'dropped' ? [delta('SUMMARY', 'dropped')] : []),
          ...(day ? [delta(day, 'enrolments')] : []),
          // Activated: has done a first thing (`lastActivityAt`). Counted
          // once, on the enrolment's own day, and kept when it is dropped.
          ...(text(image.lastActivityAt)
            ? [
                delta('SUMMARY', 'activated'),
                ...(day ? [delta(day, 'activated')] : []),
              ]
            : []),
          ...(image.firstLessonPromptState === 'answered'
            ? [delta('SUMMARY', 'promptAnswered')]
            : []),
          ...(image.firstLessonPromptState === 'dismissed'
            ? [delta('SUMMARY', 'promptDismissed')]
            : []),
        ],
        members: [],
      };
    }
    case 'itemCompletion':
      return memberContributions(
        image.courseId,
        image.userId,
        image.completedAt,
      );
    case 'quizAttempt':
      return {
        ...memberContributions(image.courseId, image.userId, image.submittedAt),
        counts: questionCounts(image),
      };
    case 'quizSummary':
      return { counts: scoreCounts(image), members: [] };
    case 'videoAnswerSheet':
      return {
        counts: sheetCounts(image),
        members: sumContributions(
          sheetEntries(image).map(({ entry }) =>
            memberContributions(image.courseId, image.userId, entry.answeredAt),
          ),
        ).members,
      };
    default:
      return NONE;
  }
};

/** What a student's lesson counts as in the funnel. */
export type FunnelStatus = 'inProgress' | 'completed';

/**
 * The status a student's `progress` record should be counted as in its
 * lesson's figures: nothing when it is `not_started` or missing, or when the
 * student's enrolment is missing or `dropped` (drop-off figures exclude
 * dropped enrolments). Read from the current records, never from a stream image, so
 * any delivery order converges (research R-3).
 */
export const funnelStatus = (
  progress: Image,
  enrolment: Image,
): FunnelStatus | undefined => {
  if (!progress || !enrolment || enrolment.status === 'dropped') {
    return undefined;
  }
  if (progress.status === 'completed') {
    return 'completed';
  }
  return progress.status === 'in_progress' ? 'inProgress' : undefined;
};

/** One student's lesson (or all their lessons) whose funnel status to settle. */
export interface FunnelTask {
  courseId: string;
  userId: string;
  /** Absent: every lesson the student has progress in. */
  lessonId?: string;
}

/**
 * The funnel work a stream change asks for. A `progress` change settles that
 * lesson; an enrolment that starts or stops counting (created, removed,
 * dropped or back from a drop) settles all the student's lessons. Which
 * status is counted is decided from current records, not from the images.
 */
export const funnelTasksOfChange = (
  entity: string,
  before: Image,
  after: Image,
): FunnelTask[] => {
  const image = after ?? before;
  const courseId = text(image?.courseId);
  const userId = text(image?.userId);
  if (!courseId || !userId) {
    return [];
  }
  if (entity === 'progress') {
    const lessonId = text(image?.lessonId);
    return lessonId ? [{ courseId, userId, lessonId }] : [];
  }
  if (entity === 'enrolment') {
    const counts = (enrolment: Image) =>
      enrolment !== undefined && enrolment.status !== 'dropped';
    return counts(before) !== counts(after) ? [{ courseId, userId }] : [];
  }
  return [];
};

/** The count a student in `status` adds to the lesson's item (none for none). */
export const funnelCounts = (
  courseId: string,
  lessonId: string,
  status: FunnelStatus | undefined,
): Delta[] =>
  status
    ? [
        {
          kind: 'lessonStats',
          courseId,
          sk: `LESSON#${lessonId}`,
          attribute: status,
          amount: 1,
        },
      ]
    : [];

/**
 * What the lesson funnel adds up to for one student's records in a course:
 * each of their lessons' `progress` against their enrolment. The stream
 * handler does not use it (it moves counts from the funnel marker); the
 * rebuild and the invariant do.
 */
export const funnelContributions = (
  progress: Image[],
  enrolment: Image,
): Contributions => ({
  counts: progress.flatMap((record) =>
    funnelCounts(
      text(record?.courseId) ?? '',
      text(record?.lessonId) ?? '',
      funnelStatus(record, enrolment),
    ).filter(({ courseId, sk }) => courseId !== '' && sk !== 'LESSON#'),
  ),
  members: [],
});

const countKey = ({ kind, courseId, sk, attribute }: Delta) =>
  `${kind} ${courseId} ${sk} ${attribute}`;

/** The deltas with equal targets added together, and those that net to 0 dropped. */
export const mergeCounts = (counts: Delta[]): Delta[] => {
  const merged = new Map<string, Delta>();
  for (const delta of counts) {
    const key = countKey(delta);
    const existing = merged.get(key);
    merged.set(key, {
      ...delta,
      amount: (existing?.amount ?? 0) + delta.amount,
    });
  }
  return [...merged.values()].filter(({ amount }) => amount !== 0);
};

const memberKey = ({ courseId, period, userId }: Member) =>
  `${courseId} ${period} ${userId}`;

/** The members with duplicates dropped. */
const distinctMembers = (members: Member[]): Member[] => [
  ...new Map(members.map((member) => [memberKey(member), member])).values(),
];

/**
 * What a change of a record adds to the aggregates: the new state's
 * contributions less the old state's. A status change moves a count from one
 * attribute to another, and a removal (no new image) takes the old
 * contributions back. A member is only ever added, never taken back.
 */
export const diffContributions = (
  before: Contributions,
  after: Contributions,
): Contributions => ({
  counts: mergeCounts([
    ...after.counts,
    ...before.counts.map((delta) => ({ ...delta, amount: -delta.amount })),
  ]),
  members: distinctMembers(after.members),
});

/** The contributions of a stream record's change, from its images. */
export const contributionsOfChange = (
  entity: string,
  before: Image,
  after: Image,
): Contributions =>
  diffContributions(
    contributions(entity, before),
    contributions(entity, after),
  );

/** The contributions of several records, summed. */
export const sumContributions = (all: Contributions[]): Contributions => ({
  counts: mergeCounts(all.flatMap(({ counts }) => counts)),
  members: distinctMembers(all.flatMap(({ members }) => members)),
});

/** One aggregate item: its key and its counters. */
export interface ExpectedAggregate {
  kind: AggregateKind;
  courseId: string;
  sk: string;
  counters: Record<string, number>;
}

/**
 * The aggregate items a set of contributions amounts to: each count on its
 * item, and each distinct member as one active learner on its period's item.
 */
export const aggregatesOf = ({
  counts,
  members,
}: Contributions): ExpectedAggregate[] => {
  const items = new Map<string, ExpectedAggregate>();
  const add = (
    kind: ExpectedAggregate['kind'],
    courseId: string,
    sk: string,
    attribute: string,
    amount: number,
  ) => {
    const key = `${kind} ${courseId} ${sk}`;
    const item = items.get(key) ?? { kind, courseId, sk, counters: {} };
    item.counters[attribute] = (item.counters[attribute] ?? 0) + amount;
    items.set(key, item);
  };
  for (const { kind, courseId, sk, attribute, amount } of counts) {
    add(kind, courseId, sk, attribute, amount);
  }
  for (const { courseId, period } of distinctMembers(members)) {
    add('periodStats', courseId, period, 'activeLearners', 1);
  }
  return [...items.values()];
};
