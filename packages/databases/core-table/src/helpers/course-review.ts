/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { EntityItem } from 'electrodb';
import { v7 as uuidv7 } from 'uuid';
import type { createCourseEntity } from '../entities/course.js';
import type {
  CourseReviewActorRole,
  CourseReviewEventType,
} from '../entities/course-review-event.js';
import type { createCoreTableService } from '../service.js';
import {
  refreshInstructorCourseUpdatedAt,
  refreshInstructorCourseUpdatedAtWrites,
} from './course-instructor.js';
import { filterEffectivelyVisible } from './curriculum.js';
import {
  cancellationReasons,
  failedAt,
  hasTransactionConflict,
  InvalidRequestError,
  VersionConflictError,
} from './errors.js';
import { notificationWrites } from './notification.js';

type CoreTable = Awaited<ReturnType<typeof createCoreTableService>>;
type TransactionWrites = Parameters<CoreTable['transaction']['write']>[0];
type TransactionEntities = Parameters<TransactionWrites>[0];
type TransactionItems = ReturnType<TransactionWrites>;
type Course = EntityItem<Awaited<ReturnType<typeof createCourseEntity>>>;

// The only writer of `courseReviewEvent` and `courseReviewQueueEntry`, and of
// a course's `submittedForReviewAt` and `takedown`. Every review transition
// is one transaction: the course, one event, the queue entry, one
// notification per instructor and the instructors' `courseUpdatedAt`. The
// publish rule (a visible content item, guarded in the same transaction) is
// `publishCourseWrites`, which the direct publish, an approval and a restore
// to published all use.

/** Longest feedback or takedown reason, in characters. */
export const COURSE_REVIEW_MESSAGE_MAX = 5000;

const MAX_ATTEMPTS = 4;

export type CourseReviewState =
  | 'draft'
  | 'in_review'
  | 'published'
  | 'taken_down'
  | 'archived';

/** Who does a transition. `name` is stored on the event as written. */
export interface CourseReviewActor {
  id: string;
  name: string;
  role: CourseReviewActorRole;
}

/** The review state a course is in, from the three attributes that hold it. */
export const courseReviewState = (
  course: Pick<Course, 'status' | 'submittedForReviewAt' | 'takedown'>,
): CourseReviewState => {
  if (course.submittedForReviewAt) {
    return 'in_review';
  }
  if (course.takedown) {
    return 'taken_down';
  }
  return course.status;
};

// ---------------------------------------------------------------- publishing

type Witness = { moduleId: string; lessonId: string; contentItemId: string };

/**
 * One effectively visible content item, with the lesson and module it sits
 * under, or undefined when students would see nothing. Reads every page: a
 * curriculum can exceed one 1 MB page.
 */
const findVisibleWitness = async (
  coreTable: CoreTable,
  courseId: string,
): Promise<Witness | undefined> => {
  const {
    data: { module: modules, lesson: lessons, contentItem: contentItems },
  } = await coreTable.collections.curriculum({ courseId }).go({ pages: 'all' });
  const visible = filterEffectivelyVisible({ modules, lessons, contentItems });
  const [witness] = visible.contentItems;
  return (
    witness && {
      moduleId: witness.moduleId,
      lessonId: witness.lessonId,
      contentItemId: witness.contentItemId,
    }
  );
};

export interface PublishCourseWritesInput {
  entities: TransactionEntities;
  course: Pick<Course, 'courseId' | 'publishedAt'>;
  /** The status the patch is conditioned on. */
  expectedStatus: 'draft' | 'archived';
  witness: Witness;
  now: string;
  /** Attributes the same patch removes. */
  remove?: ('submittedForReviewAt' | 'takedown')[];
  /** More conditions on the course, joined to the status condition by AND. */
  when?: (attr: any, op: any) => string;
  /** Sets the course's `updatedAt`, so the caller can copy it to instructors. */
  updatedAt?: string;
}

/** Where `publishCourseWrites` puts the course's patch in its items. */
export const PUBLISH_COURSE_INDEX = 0;
/** The witness checks: the module, lesson and content item, in that order. */
export const PUBLISH_WITNESS_INDEXES = [1, 2, 3] as const;

const visibleAndNotArchived = (attr: any, op: any) =>
  `${op.eq(attr.visibility, 'visible')} AND ${op.notExists(attr.archivedAt)}`;

/**
 * The four transaction items that publish a course: its patch, then checks
 * that the module, lesson and content item of `witness` are still visible,
 * so a course isn't published after its last visible content went. A caller
 * adds its own items after them and finds which of these failed with
 * `publishFailure`, never by a range. `publishedAt` is set only when the
 * course has none: it records when the course was first open to learners.
 */
export const publishCourseWrites = ({
  entities,
  course,
  expectedStatus,
  witness,
  now,
  remove = [],
  when,
  updatedAt,
}: PublishCourseWritesInput): TransactionItems => {
  const { courseId } = course;
  const patch = entities.course.patch({ courseId }).set({
    status: 'published',
    ...(course.publishedAt ? {} : { publishedAt: now }),
    ...(updatedAt ? { updatedAt } : {}),
  });
  const removing = remove.length > 0 ? patch.remove(remove) : patch;
  return [
    removing
      .where((attr, op) =>
        when
          ? `${op.eq(attr.status, expectedStatus as Course['status'])} AND ${when(attr, op)}`
          : op.eq(attr.status, expectedStatus as Course['status']),
      )
      .commit(),
    entities.module
      .check({ courseId, moduleId: witness.moduleId })
      .where(visibleAndNotArchived)
      .commit(),
    entities.lesson
      .check({
        courseId,
        moduleId: witness.moduleId,
        lessonId: witness.lessonId,
      })
      .where(visibleAndNotArchived)
      .commit(),
    entities.contentItem
      .check({
        courseId,
        moduleId: witness.moduleId,
        lessonId: witness.lessonId,
        contentItemId: witness.contentItemId,
      })
      .where(visibleAndNotArchived)
      .commit(),
  ];
};

/**
 * Which part of a cancelled publish transaction failed, by exact index (the
 * caller's own items come after the publish items): the `course`'s status or
 * other condition, the guarded `content`, or neither (a conflict with another
 * transaction, or a caller's own item).
 */
export const publishFailure = (
  reasons: ReturnType<typeof cancellationReasons>,
): 'course' | 'content' | undefined => {
  if (failedAt(reasons, PUBLISH_COURSE_INDEX)) {
    return 'course';
  }
  return PUBLISH_WITNESS_INDEXES.some((index) => failedAt(reasons, index))
    ? 'content'
    : undefined;
};

export type PublishCourseOutcome =
  | { outcome: 'published' | 'already_published'; course: Course }
  | {
      outcome:
        | 'not_found'
        | 'archived'
        | 'in_review'
        | 'no_visible_content'
        | 'content_changed'
        | 'course_changed'
        | 'transaction_conflict';
    };

export interface PublishCourseInput {
  coreTable: CoreTable;
  courseId: string;
  /** Recorded on the `published` event. */
  actor: CourseReviewActor;
  /** The status the course must have; `draft` unless a caller says. */
  expectedStatus?: 'draft' | 'archived';
  now?: Date;
}

const readCourse = async (coreTable: CoreTable, courseId: string) =>
  (await coreTable.entities.course.get({ courseId }).go()).data ?? undefined;

const eventItem = (
  entities: TransactionEntities,
  event: {
    courseId: string;
    eventId: string;
    now: string;
    type: CourseReviewEventType;
    actor: CourseReviewActor;
    message?: string;
  },
) =>
  entities.courseReviewEvent
    .create({
      courseId: event.courseId,
      eventId: event.eventId,
      occurredAt: event.now,
      type: event.type,
      actorId: event.actor.id,
      actorName: event.actor.name,
      actorRole: event.actor.role,
      ...(event.message === undefined ? {} : { message: event.message }),
    })
    .commit();

/**
 * Publishes a course: at least one effectively visible item, checked in the
 * same transaction that sets `published` (`publishCourseWrites`), with a
 * `published` event. Repeating it on a published course writes nothing
 * (`already_published`); an archived course must be restored first
 * (`archived`). Does not check whether review is required: that is the
 * caller's rule. The instructors' `courseUpdatedAt` is refreshed after the
 * transaction.
 */
export const publishCourse = async ({
  coreTable,
  courseId,
  actor,
  expectedStatus = 'draft',
  now = new Date(),
}: PublishCourseInput): Promise<PublishCourseOutcome> => {
  const course = await readCourse(coreTable, courseId);
  if (!course) {
    return { outcome: 'not_found' };
  }
  if (course.status === 'published') {
    return { outcome: 'already_published', course };
  }
  if (course.status !== expectedStatus) {
    return {
      outcome: course.status === 'archived' ? 'archived' : 'course_changed',
    };
  }
  // A waiting course is published only by an administrator's approval, which
  // also takes it out of the queue.
  if (course.submittedForReviewAt) {
    return { outcome: 'in_review' };
  }

  const witness = await findVisibleWitness(coreTable, courseId);
  if (!witness) {
    return { outcome: 'no_visible_content' };
  }

  const at = now.toISOString();
  const { canceled, data: results } = await coreTable.transaction
    .write((entities) => [
      ...publishCourseWrites({
        entities,
        course,
        expectedStatus,
        witness,
        now: at,
        // A submission that lands between the read and the write wins.
        when: (attr, op) => op.notExists(attr.submittedForReviewAt),
      }),
      eventItem(entities, {
        courseId,
        eventId: uuidv7(),
        now: at,
        type: 'published',
        actor,
      }),
    ])
    .go();

  if (canceled) {
    const reasons = cancellationReasons(results);
    const failure = publishFailure(reasons);
    if (failure === 'course') {
      // Another request moved the course on between the read and the write.
      const current = await readCourse(coreTable, courseId);
      if (current?.status === 'published') {
        return { outcome: 'already_published', course: current };
      }
      return current?.submittedForReviewAt
        ? { outcome: 'in_review' }
        : { outcome: 'course_changed' };
    }
    if (failure === 'content') {
      return { outcome: 'content_changed' };
    }
    if (hasTransactionConflict(reasons)) {
      return { outcome: 'transaction_conflict' };
    }
    throw new Error('Failed to publish the course');
  }

  // Transactions don't return the written attributes.
  const published = await readCourse(coreTable, courseId);
  if (!published) {
    return { outcome: 'not_found' };
  }
  await refreshInstructorCourseUpdatedAt(
    coreTable,
    courseId,
    published.updatedAt,
  );
  return { outcome: 'published', course: published };
};

/** The actor of an event nobody did in a request: a backfill or a seeded course. */
export const SYSTEM_ACTOR: CourseReviewActor = {
  id: 'system',
  name: 'System',
  role: 'system',
};

/**
 * The record of a system `published` event, for a writer that puts events
 * itself (a seed script writing a batch).
 */
export const systemPublishedEvent = (event: {
  courseId: string;
  eventId: string;
  occurredAt: string;
}) => ({
  ...event,
  type: 'published' as const,
  actorId: SYSTEM_ACTOR.id,
  actorName: SYSTEM_ACTOR.name,
  actorRole: SYSTEM_ACTOR.role,
});

const PUBLISHING_EVENTS: CourseReviewEventType[] = [
  'approved',
  'restored',
  'published',
];

/**
 * Records that a published course was published, when no event says so: a
 * `published` event by the system, dated the course's `publishedAt`. For a
 * scan outside a user request (the backfill) and for courses a script seeds
 * already published. `already_recorded` when the course has an `approved`,
 * `restored` or `published` event, so running it twice writes once.
 */
export const recordPublishedEvent = async (
  coreTable: CoreTable,
  course: Pick<Course, 'courseId' | 'publishedAt'>,
  now: Date = new Date(),
): Promise<'recorded' | 'already_recorded'> => {
  const { courseId } = course;
  const { data: events } = await coreTable.entities.courseReviewEvent.query
    .primary({ courseId })
    .go({ pages: 'all' });
  if (events.some(({ type }) => PUBLISHING_EVENTS.includes(type))) {
    return 'already_recorded';
  }
  await coreTable.entities.courseReviewEvent
    .create(
      systemPublishedEvent({
        courseId,
        eventId: uuidv7(),
        occurredAt: course.publishedAt ?? now.toISOString(),
      }),
    )
    .go();
  return 'recorded';
};

// --------------------------------------------------------------- transitions

export type CourseReviewOutcome =
  | { outcome: 'ok'; course: Course }
  | {
      outcome:
        | 'not_found'
        | 'wrong_state'
        | 'teaches_course'
        | 'no_visible_content'
        | 'content_changed'
        | 'already_decided';
    };

export interface CourseReviewInput {
  coreTable: CoreTable;
  courseId: string;
  actor: CourseReviewActor;
  now?: Date;
}

export interface CourseReviewMessageInput extends CourseReviewInput {
  /** Plain text of 1 to `COURSE_REVIEW_MESSAGE_MAX` characters. */
  message: string;
}

const checkedMessage = (message: string, what: string) => {
  const trimmed = message.trim();
  if (trimmed.length === 0) {
    throw new InvalidRequestError(`Say what the ${what} is`);
  }
  if (trimmed.length > COURSE_REVIEW_MESSAGE_MAX) {
    throw new InvalidRequestError(
      `The ${what} is at most ${COURSE_REVIEW_MESSAGE_MAX} characters`,
    );
  }
  return trimmed;
};

// What one attempt builds from a read: the transaction's items, in order.
// `publishes` says the first four are `publishCourseWrites`' (so a failed
// witness check is `content_changed`).
interface Attempt {
  items: (entities: TransactionEntities) => TransactionItems;
  publishes: boolean;
}

type Planned = { stop: CourseReviewOutcome } | { attempt: Attempt };

interface Read {
  course: Course;
  instructorIds: string[];
}

// Runs one transition: read, plan from what was read, write in one
// transaction. A cancellation at the course's own condition means another
// request got there first (`already_decided`); one at the guarded content is
// `content_changed`. Anything else (an instructor's notification state moved,
// an instructor was removed, a transaction conflict) is retried from a fresh
// read, up to `MAX_ATTEMPTS` times.
const transition = async (
  { coreTable, courseId }: CourseReviewInput,
  plan: (read: Read) => Promise<Planned> | Planned,
): Promise<CourseReviewOutcome> => {
  for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
    const course = await readCourse(coreTable, courseId);
    if (!course) {
      return { outcome: 'not_found' };
    }
    const { data: instructors } =
      await coreTable.entities.courseInstructor.query
        .primary({ courseId })
        .go({ pages: 'all' });
    const planned = await plan({
      course,
      instructorIds: instructors.map(({ instructorId }) => instructorId),
    });
    if ('stop' in planned) {
      return planned.stop;
    }
    const { canceled, data: results } = await coreTable.transaction
      .write(planned.attempt.items)
      .go();
    if (!canceled) {
      const written = await readCourse(coreTable, courseId);
      return written
        ? { outcome: 'ok', course: written }
        : { outcome: 'not_found' };
    }
    const reasons = cancellationReasons(results);
    if (planned.attempt.publishes) {
      const failure = publishFailure(reasons);
      if (failure === 'course') {
        return { outcome: 'already_decided' };
      }
      if (failure === 'content') {
        return { outcome: 'content_changed' };
      }
    } else if (failedAt(reasons, PUBLISH_COURSE_INDEX)) {
      return { outcome: 'already_decided' };
    }
    if (reasons.length === 0) {
      throw new Error('The course review transaction was cancelled');
    }
  }
  throw new VersionConflictError();
};

const stop = (
  outcome: Exclude<CourseReviewOutcome['outcome'], 'ok'>,
): Planned => ({
  stop: { outcome } as CourseReviewOutcome,
});

// The course's patch for a transition that doesn't publish: sets `updatedAt`
// to the instant the instructors' copies get.
const patchCourse = (
  entities: TransactionEntities,
  courseId: string,
  at: string,
  change: { set?: Record<string, unknown>; remove?: string[] },
  when: (attr: any, op: any) => string,
) => {
  const set = entities.course
    .patch({ courseId })
    .set({ ...change.set, updatedAt: at } as never);
  const removing =
    change.remove && change.remove.length > 0
      ? set.remove(change.remove as never)
      : set;
  return removing.where(when as never).commit();
};

const queueEntryDelete = (
  entities: TransactionEntities,
  course: Course,
): TransactionItems =>
  course.submittedForReviewAt
    ? [
        entities.courseReviewQueueEntry
          .delete({
            courseId: course.courseId,
            submittedAt: course.submittedForReviewAt,
          })
          .commit(),
      ]
    : [];

// One notification per instructor, with the event's id as dedupe key.
const notifications = async (
  coreTable: CoreTable,
  {
    type,
    course,
    instructorIds,
    eventId,
    at,
    message,
  }: {
    type: string;
    course: Course;
    instructorIds: string[];
    eventId: string;
    at: string;
    message?: string;
  },
): Promise<TransactionItems> =>
  (
    await Promise.all(
      instructorIds.map((userId) =>
        notificationWrites(coreTable, {
          type,
          userId,
          params: {
            courseId: course.courseId,
            courseTitle: course.title,
            ...(message === undefined ? {} : { message }),
          },
          dedupeKey: `${course.courseId}:${eventId}`,
          occurredAt: at,
        }),
      ),
    )
  ).flat();

// The submission the course holds, as a condition: the exact timestamp read.
const submissionIs = (course: Course) => (attr: any, op: any) =>
  op.eq(attr.submittedForReviewAt, course.submittedForReviewAt);

const isWaiting = (course: Course) =>
  courseReviewState(course) === 'in_review' &&
  (course.status === 'draft' || course.status === 'archived');

const teaches = (read: Read, actor: CourseReviewActor) =>
  read.instructorIds.includes(actor.id);

/**
 * An instructor sends a draft, or a taken-down course, for review. Needs at
 * least one visible content item, guarded in the transaction as publish does.
 * Writes `submittedForReviewAt`, a `submitted` event and the queue entry.
 */
export const submitCourseForReview = (
  input: CourseReviewInput,
): Promise<CourseReviewOutcome> => {
  const { coreTable, courseId, actor, now = new Date() } = input;
  const at = now.toISOString();
  return transition(input, async (read) => {
    const { course, instructorIds } = read;
    const state = courseReviewState(course);
    if (state !== 'draft' && state !== 'taken_down') {
      return stop('wrong_state');
    }
    const witness = await findVisibleWitness(coreTable, courseId);
    if (!witness) {
      return stop('no_visible_content');
    }
    const takenDown = course.takedown !== undefined;
    const eventId = uuidv7();
    return {
      attempt: {
        publishes: true,
        items: (entities) => [
          // The course's patch and the three witness checks, in the order
          // publishCourseWrites puts them.
          patchCourse(
            entities,
            courseId,
            at,
            { set: { submittedForReviewAt: at } },
            (attr, op) =>
              [
                op.eq(attr.status, course.status),
                op.notExists(attr.submittedForReviewAt),
                course.takedown
                  ? op.eq(attr.takedown.at, course.takedown.at)
                  : op.notExists(attr.takedown),
              ].join(' AND '),
          ),
          ...publishCourseWrites({
            entities,
            course,
            expectedStatus: 'draft',
            witness,
            now: at,
          }).slice(1),
          eventItem(entities, {
            courseId,
            eventId,
            now: at,
            type: 'submitted',
            actor,
          }),
          entities.courseReviewQueueEntry
            .create({ courseId, submittedAt: at, takenDown })
            .commit(),
          ...refreshInstructorCourseUpdatedAtWrites(
            entities,
            courseId,
            instructorIds,
            at,
          ),
        ],
      },
    };
  });
};

/**
 * An instructor takes a course back from review: to draft, or to taken down.
 * Removes `submittedForReviewAt` and the queue entry; writes a `withdrawn`
 * event.
 */
export const withdrawCourseFromReview = (
  input: CourseReviewInput,
): Promise<CourseReviewOutcome> => {
  const { courseId, actor, now = new Date() } = input;
  const at = now.toISOString();
  return transition(input, ({ course, instructorIds }) => {
    if (!isWaiting(course)) {
      return stop('wrong_state');
    }
    const eventId = uuidv7();
    return {
      attempt: {
        publishes: false,
        items: (entities) => [
          patchCourse(
            entities,
            courseId,
            at,
            { remove: ['submittedForReviewAt'] },
            submissionIs(course),
          ),
          eventItem(entities, {
            courseId,
            eventId,
            now: at,
            type: 'withdrawn',
            actor,
          }),
          ...queueEntryDelete(entities, course),
          ...refreshInstructorCourseUpdatedAtWrites(
            entities,
            courseId,
            instructorIds,
            at,
          ),
        ],
      },
    };
  });
};

/**
 * An administrator who doesn't teach the course approves it: published
 * through `publishCourseWrites` (an existing `publishedAt` is kept), the
 * takedown cleared, the queue entry deleted, every instructor told.
 */
export const approveCourse = (
  input: CourseReviewInput,
): Promise<CourseReviewOutcome> => {
  const { coreTable, courseId, actor, now = new Date() } = input;
  const at = now.toISOString();
  return transition(input, async (read) => {
    const { course, instructorIds } = read;
    if (teaches(read, actor)) {
      return stop('teaches_course');
    }
    if (!isWaiting(course)) {
      return stop('wrong_state');
    }
    const witness = await findVisibleWitness(coreTable, courseId);
    if (!witness) {
      return stop('no_visible_content');
    }
    const eventId = uuidv7();
    const told = await notifications(coreTable, {
      type: 'course_review.approved',
      course,
      instructorIds,
      eventId,
      at,
    });
    return {
      attempt: {
        publishes: true,
        items: (entities) => [
          ...publishCourseWrites({
            entities,
            course,
            expectedStatus: course.status as 'draft' | 'archived',
            witness,
            now: at,
            remove: ['submittedForReviewAt', 'takedown'],
            when: submissionIs(course),
            updatedAt: at,
          }),
          eventItem(entities, {
            courseId,
            eventId,
            now: at,
            type: 'approved',
            actor,
          }),
          ...queueEntryDelete(entities, course),
          ...told,
          ...refreshInstructorCourseUpdatedAtWrites(
            entities,
            courseId,
            instructorIds,
            at,
          ),
        ],
      },
    };
  });
};

/**
 * An administrator who doesn't teach the course sends it back with
 * feedback: to draft, or to taken down. Removes `submittedForReviewAt` and
 * the queue entry, and tells every instructor.
 */
export const requestCourseChanges = async (
  input: CourseReviewMessageInput,
): Promise<CourseReviewOutcome> => {
  const { coreTable, courseId, actor, now = new Date() } = input;
  const message = checkedMessage(input.message, 'feedback');
  const at = now.toISOString();
  return transition(input, async (read) => {
    const { course, instructorIds } = read;
    if (teaches(read, actor)) {
      return stop('teaches_course');
    }
    if (!isWaiting(course)) {
      return stop('wrong_state');
    }
    const eventId = uuidv7();
    const told = await notifications(coreTable, {
      type: 'course_review.changes_requested',
      course,
      instructorIds,
      eventId,
      at,
      message,
    });
    return {
      attempt: {
        publishes: false,
        items: (entities) => [
          patchCourse(
            entities,
            courseId,
            at,
            { remove: ['submittedForReviewAt'] },
            submissionIs(course),
          ),
          eventItem(entities, {
            courseId,
            eventId,
            now: at,
            type: 'changes_requested',
            actor,
            message,
          }),
          ...queueEntryDelete(entities, course),
          ...told,
          ...refreshInstructorCourseUpdatedAtWrites(
            entities,
            courseId,
            instructorIds,
            at,
          ),
        ],
      },
    };
  });
};

/**
 * An administrator who doesn't teach the course takes it down: archived,
 * with `takedown` recording who, why and the status it had. Only a published
 * course, or an archived one that was published once, can be taken down.
 */
export const takeDownCourse = async (
  input: CourseReviewMessageInput,
): Promise<CourseReviewOutcome> => {
  const { coreTable, courseId, actor, now = new Date() } = input;
  const reason = checkedMessage(input.message, 'reason');
  const at = now.toISOString();
  return transition(input, async (read) => {
    const { course, instructorIds } = read;
    if (teaches(read, actor)) {
      return stop('teaches_course');
    }
    const priorStatus = course.status;
    if (
      priorStatus === 'draft' ||
      course.takedown ||
      course.submittedForReviewAt ||
      (priorStatus === 'archived' && course.publishedAt === undefined)
    ) {
      return stop('wrong_state');
    }
    const eventId = uuidv7();
    const told = await notifications(coreTable, {
      type: 'course_review.taken_down',
      course,
      instructorIds,
      eventId,
      at,
      message: reason,
    });
    return {
      attempt: {
        publishes: false,
        items: (entities) => [
          patchCourse(
            entities,
            courseId,
            at,
            {
              set: {
                status: 'archived',
                takedown: {
                  at,
                  byUserId: actor.id,
                  byName: actor.name,
                  reason,
                  priorStatus,
                },
              },
            },
            (attr, op) =>
              [
                op.eq(attr.status, priorStatus),
                op.notExists(attr.takedown),
                op.notExists(attr.submittedForReviewAt),
              ].join(' AND '),
          ),
          eventItem(entities, {
            courseId,
            eventId,
            now: at,
            type: 'taken_down',
            actor,
            message: reason,
          }),
          ...told,
          ...refreshInstructorCourseUpdatedAtWrites(
            entities,
            courseId,
            instructorIds,
            at,
          ),
        ],
      },
    };
  });
};

/**
 * An administrator who doesn't teach the course lifts a takedown: the course
 * returns to `takedown.priorStatus`. To `published` it runs publish's content
 * check and keeps `publishedAt`; to `archived` it runs none and the course
 * stays archived. A resubmitted course's queue entry is deleted either way.
 */
export const restoreTakenDownCourse = (
  input: CourseReviewInput,
): Promise<CourseReviewOutcome> => {
  const { coreTable, courseId, actor, now = new Date() } = input;
  const at = now.toISOString();
  return transition(input, async (read) => {
    const { course, instructorIds } = read;
    if (teaches(read, actor)) {
      return stop('teaches_course');
    }
    const { takedown } = course;
    if (!takedown || course.status !== 'archived') {
      return stop('wrong_state');
    }
    const toPublished = takedown.priorStatus === 'published';
    const witness = toPublished
      ? await findVisibleWitness(coreTable, courseId)
      : undefined;
    if (toPublished && !witness) {
      return stop('no_visible_content');
    }
    const eventId = uuidv7();
    const told = await notifications(coreTable, {
      type: 'course_review.restored',
      course,
      instructorIds,
      eventId,
      at,
    });
    const when = (attr: any, op: any) =>
      [
        op.eq(attr.takedown.at, takedown.at),
        course.submittedForReviewAt
          ? op.eq(attr.submittedForReviewAt, course.submittedForReviewAt)
          : op.notExists(attr.submittedForReviewAt),
      ].join(' AND ');
    const rest = (entities: TransactionEntities): TransactionItems => [
      eventItem(entities, {
        courseId,
        eventId,
        now: at,
        type: 'restored',
        actor,
      }),
      ...queueEntryDelete(entities, course),
      ...told,
      ...refreshInstructorCourseUpdatedAtWrites(
        entities,
        courseId,
        instructorIds,
        at,
      ),
    ];
    return {
      attempt: {
        publishes: toPublished,
        items: (entities) => [
          ...(witness
            ? publishCourseWrites({
                entities,
                course,
                expectedStatus: 'archived',
                witness,
                now: at,
                remove: ['submittedForReviewAt', 'takedown'],
                when,
                updatedAt: at,
              })
            : [
                patchCourse(
                  entities,
                  courseId,
                  at,
                  { remove: ['submittedForReviewAt', 'takedown'] },
                  (attr, op) =>
                    `${op.eq(attr.status, 'archived')} AND ${when(attr, op)}`,
                ),
              ]),
          ...rest(entities),
        ],
      },
    };
  });
};
