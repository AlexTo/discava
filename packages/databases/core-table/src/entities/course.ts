/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { Entity } from 'electrodb';
import { getDynamoDBClient, resolveTableName } from '../client.js';
import { LANGUAGES, LEVELS } from '../helpers/catalogue-vocabulary.js';

// Primary key attribute is named `courseId`, not `id`, so it matches the
// composite attribute name Module/Lesson use for their own pk. ElectroDB
// requires an exact attribute-name match (not just an equal rendered value)
// for entities to share a partition in a Service collection (`curriculum`,
// see ../service.ts) - a mismatch here silently splits the Course's own
// item into a different physical partition than its Modules/Lessons.
export const createCourseEntity = async () =>
  new Entity(
    {
      model: {
        entity: 'course',
        version: '1',
        service: 'CoreTable',
      },
      attributes: {
        courseId: {
          type: 'string',
          required: true,
        },
        title: {
          type: 'string',
          required: true,
        },
        description: {
          type: 'string',
        },
        // The instructor's own first-lesson prompt: plain text, 1 to 200
        // characters after trimming. Absent means the course uses
        // DEFAULT_FIRST_LESSON_PROMPT. Written only by instructor-api's
        // course.setFirstLessonPrompt, which removes it when cleared.
        firstLessonPrompt: {
          type: 'string',
        },
        status: {
          type: ['draft', 'published', 'archived'] as const,
          required: true,
          default: 'draft',
        },
        // The course's display image in the public media bucket (#76), a
        // 16:9 JPEG cropped in the browser. Absent until one's uploaded.
        imageKey: {
          type: 'string',
        },
        // When an instructor last added, replaced or removed the preview
        // video. Admin review reads it as a change to the course: the preview
        // is its own record, so processing never touches it. Always written
        // with the same `updatedAt`.
        previewChangedAt: {
          type: 'string',
        },
        // Set when the course is first published and never cleared. A course
        // with this set has been open to students, so archiving and
        // restoring it can't send it back to draft, where deletes are
        // permanent.
        publishedAt: {
          type: 'string',
        },
        // Set while the course waits for an administrator's review: on a
        // draft, or on an archived course that was taken down and is
        // resubmitted. Absent otherwise. Written only by helpers/course-review.ts,
        // which removes it in every transition out of the waiting state.
        submittedForReviewAt: {
          type: 'string',
        },
        // Set while an administrator has the course taken down (it is
        // archived, so learners see it as archived). `priorStatus` is the
        // status the course had then, which a restore returns it to. Written
        // only by helpers/course-review.ts.
        takedown: {
          type: 'map',
          properties: {
            at: { type: 'string', required: true },
            byUserId: { type: 'string', required: true },
            byName: { type: 'string', required: true },
            reason: { type: 'string', required: true },
            priorStatus: {
              type: ['published', 'archived'] as const,
              required: true,
            },
          },
        },
        // The last `order` handed to one of its modules. Adding or restoring
        // one claims the next in the same transaction, conditioned on this,
        // so two added at once can't share an `order` (#71). Absent until the
        // first is added.
        lastChildOrder: {
          type: 'number',
        },
        // Whether finishing the course earns a certificate. Required, set to
        // true on creation; nothing reads a missing value as on.
        certificatesEnabled: {
          type: 'boolean',
          required: true,
        },
        // What a student must have done, beyond completing the course, to earn
        // a certificate. Required, set to DEFAULT_CERTIFICATE_CRITERIA on
        // creation; nothing reads a missing value as "no criteria" (as
        // `certificatesEnabled` above). `version` goes up with every change
        // that alters a value; `minUploadScorePercent` is for graded uploads.
        certificateCriteria: {
          type: 'map',
          required: true,
          properties: {
            version: { type: 'number', required: true },
            requireQuizPass: { type: 'boolean', required: true },
            minUploadScorePercent: { type: 'number' },
          },
        },
        // What the course costs, in the smallest unit of `priceCurrency`
        // (cents or pence). `0` is free; otherwise 100 to 1,000,000. Required,
        // set to 0 on creation; nothing reads a missing value as free. Written
        // only by instructor-api's `course.setPrice`.
        priceAmount: {
          type: 'number',
          required: true,
        },
        // An ISO currency code from the supported list. Required, set to USD
        // on creation and kept when the price goes back to 0, so the price form
        // always has a value; nothing reads a missing value as USD.
        priceCurrency: {
          type: 'string',
          required: true,
        },
        // When the price last went from 0 to a non-zero amount. Present exactly
        // when `priceAmount` is above 0: a change between two non-zero amounts
        // leaves it, and going back to 0 removes it. Enrolments made before it
        // are free ones the course keeps.
        pricedAt: {
          type: 'string',
        },
        // How the catalogue files and filters the course. All optional: a
        // course without them is simply under no facet value. Written only by
        // courseCatalogueWrites, which normalises and validates them.
        categoryId: {
          type: 'string',
        },
        tags: {
          type: 'list',
          items: { type: 'string' },
        },
        level: {
          type: LEVELS,
        },
        language: {
          type: LANGUAGES,
        },
        // Caption languages the course's videos are translated into, in the
        // instructor's order. Written only by setCourseCaptionLanguages
        // (helpers/course-catalogue.ts).
        captionLanguages: {
          type: 'list',
          items: { type: 'string' },
        },
        durationHours: {
          type: 'number',
        },
        // What a learner will be able to do, and what they need first, shown
        // on the public landing page. Optional lists of up to 10 short items.
        // Written only by courseLandingWrites, which normalises them.
        learningOutcomes: {
          type: 'list',
          items: { type: 'string' },
        },
        requirements: {
          type: 'list',
          items: { type: 'string' },
        },
        createdAt: {
          type: 'string',
          required: true,
          default: () => new Date().toISOString(),
          readOnly: true,
        },
        updatedAt: {
          type: 'string',
          required: true,
          default: () => new Date().toISOString(),
          watch: '*',
          // A writer may pass the instant itself, so it can copy the same
          // value to the course's instructors in one transaction
          // (courseLandingWrites); any other write stamps the time.
          set: (value?: string) => value ?? new Date().toISOString(),
        },
      },
      indexes: {
        primary: {
          collection: 'curriculum',
          pk: {
            field: 'pk',
            composite: ['courseId'],
          },
          sk: {
            field: 'sk',
            composite: ['courseId'],
          },
        },
        // List published courses for public discovery. courseId is a UUIDv7,
        // so it's already sortable by creation time without needing a
        // separate timestamp in the sort key.
        byStatus: {
          index: 'gsi1pk-gsi1sk-index',
          pk: {
            field: 'gsi1pk',
            composite: ['status'],
          },
          sk: {
            field: 'gsi1sk',
            composite: ['courseId'],
          },
        },
      },
    },
    { client: getDynamoDBClient(), table: await resolveTableName() },
  );
