/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { z } from 'zod';
import {
  createPaginatedQueryOutputSchema,
  QueryInputSchema,
} from './common.js';

export const CourseStatusSchema = z.enum(['draft', 'published', 'archived']);

export const CourseSchema = z.object({
  courseId: z.string().max(128),
  title: z.string(),
  description: z.string().optional(),
  status: CourseStatusSchema,
  // Key of its display image in the public media bucket (#76); portals put
  // it after runtime-config's media.PublicMediaBucket base URL.
  imageKey: z.string().optional(),
  // What the course costs: the smallest currency unit (0 is free) and its
  // ISO code. The price history and any order are never part of an output.
  priceAmount: z.number(),
  priceCurrency: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type ICourse = z.output<typeof CourseSchema>;

// Where a course is in review, from its status, submission and takedown. Only
// the state is ever listed: never the feedback or the takedown reason.
export const CourseReviewStateSchema = z.enum([
  'draft',
  'in_review',
  'published',
  'taken_down',
  'archived',
]);

export type ICourseReviewState = z.output<typeof CourseReviewStateSchema>;

// A course as an instructor's list shows it, with its badge's state.
export const ListedCourseSchema = CourseSchema.extend({
  reviewState: CourseReviewStateSchema,
});

export const ListCoursesByInstructorInputSchema = QueryInputSchema.extend({
  instructorId: z.string().max(128),
});

export type IListCoursesByInstructorInput = z.output<
  typeof ListCoursesByInstructorInputSchema
>;

export const ListCoursesByInstructorOutputSchema =
  createPaginatedQueryOutputSchema(ListedCourseSchema);

export const InstructorSchema = z.object({
  userId: z.string().max(128),
  email: z.string().optional(),
  givenName: z.string().optional(),
  familyName: z.string().optional(),
});

export type IInstructor = z.output<typeof InstructorSchema>;

export const ListInstructorsForCourseInputSchema = QueryInputSchema.extend({
  courseId: z.string().max(128),
});

export type IListInstructorsForCourseInput = z.output<
  typeof ListInstructorsForCourseInputSchema
>;

export const ListInstructorsForCourseOutputSchema =
  createPaginatedQueryOutputSchema(InstructorSchema);

export const PublicListCoursesInputSchema = QueryInputSchema;

export type IPublicListCoursesInput = z.output<
  typeof PublicListCoursesInputSchema
>;

// A course as the catalogue lists it, with its rating: the average to one
// decimal (absent when unrated) and how many ratings it has.
export const PublicListCourseSchema = CourseSchema.extend({
  ratingAverage: z.number().optional(),
  ratingCount: z.number(),
});

export const PublicListCoursesOutputSchema = createPaginatedQueryOutputSchema(
  PublicListCourseSchema,
);

export const ViewCourseInputSchema = z.object({
  courseId: z.string().max(128),
});

export type IViewCourseInput = z.output<typeof ViewCourseInputSchema>;

const ContentItemBaseSchema = {
  contentItemId: z.string().max(128),
  lessonId: z.string().max(128),
  moduleId: z.string().max(128),
  courseId: z.string().max(128),
  status: z.enum(['pending', 'ready', 'failed']),
  title: z.string(),
  description: z.string().optional(),
  order: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
};

export const ContentItemSchema = z.discriminatedUnion('type', [
  z.object({
    ...ContentItemBaseSchema,
    type: z.literal('video'),
    s3Key: z.string(),
    mimeType: z.string(),
    durationSeconds: z.number().optional(),
  }),
  z.object({
    ...ContentItemBaseSchema,
    type: z.literal('text'),
    body: z.string(),
  }),
  // Deliberately without `questions` and `answerKey`: this output is
  // stripped to the fields below, so a quiz's key can't leak through a
  // course read. Students get a quiz's questions from quiz.view.
  z.object({
    ...ContentItemBaseSchema,
    type: z.literal('quiz'),
  }),
  // Without its storage key: the file is downloaded through
  // contentItem.fileUrl's signed link (#102).
  z.object({
    ...ContentItemBaseSchema,
    type: z.literal('file'),
    fileName: z.string(),
    fileSize: z.number(),
    mimeType: z.string(),
  }),
  // An upload assignment (#102). `body` holds its instructions; students
  // submit through the `assignment` router, so no storage key is exposed.
  z.object({
    ...ContentItemBaseSchema,
    type: z.literal('assignment'),
    body: z.string(),
    // A submission after this is accepted but marked late.
    dueAt: z.string().optional(),
    maxPoints: z.number(),
  }),
]);

export type IContentItem = z.output<typeof ContentItemSchema>;

export const LessonSchema = z.object({
  lessonId: z.string().max(128),
  moduleId: z.string().max(128),
  courseId: z.string().max(128),
  title: z.string(),
  description: z.string().optional(),
  // An assignment lesson holds one item: a quiz or an upload assignment.
  kind: z.enum(['lesson', 'assignment']),
  order: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
  contentItems: z.array(ContentItemSchema),
});

export type ILesson = z.output<typeof LessonSchema>;

export const ModuleSchema = z.object({
  moduleId: z.string().max(128),
  courseId: z.string().max(128),
  title: z.string(),
  description: z.string().optional(),
  order: z.number(),
  createdAt: z.string(),
  updatedAt: z.string(),
  lessons: z.array(LessonSchema),
});

export type IModule = z.output<typeof ModuleSchema>;

export const ViewCourseOutputSchema = CourseSchema.extend({
  // The text to show in the first lesson: the course's own, else the default.
  firstLessonPrompt: z.string(),
  // Whether the caller reads the course as a student or as an administrator
  // reviewing it. A reviewer's reading is read-only and records nothing.
  viewer: z.enum(['learner', 'reviewer']),
  modules: z.array(ModuleSchema),
});

export type IViewCourseOutput = z.output<typeof ViewCourseOutputSchema>;

// Anonymous course preview (public landing page "Learn more"): titles/
// descriptions/ordering only, no content items - those aren't meant to be
// readable before enrolling, and aren't fetched for this procedure anyway.
export const PublicLessonSchema = LessonSchema.omit({
  contentItems: true,
}).extend({
  // Whether anyone may open this lesson without enrolling (an open preview).
  freePreview: z.boolean(),
});

export type IPublicLesson = z.output<typeof PublicLessonSchema>;

export const PublicModuleSchema = ModuleSchema.omit({ lessons: true }).extend({
  lessons: z.array(PublicLessonSchema),
});

export type IPublicModule = z.output<typeof PublicModuleSchema>;

// An instructor as a course's landing page shows them. No instructor ID: the
// handle is the public address of their profile.
export const PublicInstructorSchema = z.object({
  handle: z.string(),
  displayName: z.string(),
  headline: z.string().optional(),
  // Key in the public media bucket; the client builds the URL.
  photoKey: z.string().optional(),
});

export type IPublicInstructor = z.output<typeof PublicInstructorSchema>;

export const PublicViewCourseOutputSchema = CourseSchema.extend({
  modules: z.array(PublicModuleSchema),
  learningOutcomes: z.array(z.string()),
  requirements: z.array(z.string()),
  level: z.string().optional(),
  language: z.string().optional(),
  durationHours: z.number().optional(),
  category: z.object({ slug: z.string(), name: z.string() }).optional(),
  instructors: z.array(PublicInstructorSchema),
  // Only while the course's preview video can be played right now; never its
  // keys or nonces.
  preview: z.object({ durationSeconds: z.number() }).optional(),
  // The refund terms of a priced course, from core-table, so the page and
  // the API can't state different ones.
  refundWindowDays: z.number().optional(),
  refundProgressLimitPercent: z.number().optional(),
});

export type IPublicViewCourseOutput = z.output<
  typeof PublicViewCourseOutputSchema
>;
