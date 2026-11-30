/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import {
  addSetting,
  CoreTable,
  ImportedStripeSecrets,
  InstructorApi,
  InstructorPortal,
  LessonMediaBucket,
  LessonMediaUploadBucket,
  PublicMediaBucket,
  type StripeSecrets,
  UserIdentity,
} from '@discava/common-constructs';
import type {
  CaptionTranslationSettings,
  CourseReviewSettings,
  InstructorApiComponentConfig,
} from '@discava/common-infra-config';
import { localPortalOrigins } from '@discava/common-infra-config/local-portals';
import { Stack, StackProps } from 'aws-cdk-lib';
import { Construct } from 'constructs';
import { captionTranslationSetting } from './caption-translation-settings.js';
import { courseReviewSetting } from './course-review-settings.js';
import type { MediaPipelineStack } from './media-pipeline-stack.js';
import { privilegedHandler, trpcApiProps } from './trpc-api-props.js';

type InstructorApiIntegrations = ReturnType<
  ReturnType<typeof InstructorApi.defaultIntegrations>['build']
>;

// Procedures that can delete a lesson video's S3 objects: deleting a lesson
// or module cascades to its content items, as does every permanent delete.
const CASCADE_DELETE_PROCEDURES = [
  'lesson.delete',
  'module.delete',
  'contentItem.deletePermanently',
  'lesson.deletePermanently',
  'module.deletePermanently',
] as const;

// The contentItem procedures that can reach bestEffortCancelTranscodeJob(s).
const TRANSCODE_CANCEL_PROCEDURES = [
  'contentItem.createVideo',
  'contentItem.updateVideo',
  'contentItem.delete',
  ...CASCADE_DELETE_PROCEDURES,
] as const;

export interface InstructorApiStackProps extends StackProps {
  /** Settings for the instructor API construct. @default all enabled */
  readonly instructorApi?: InstructorApiComponentConfig;
  readonly identity: UserIdentity;
  readonly coreTable: CoreTable;
  readonly lessonMediaBucket: LessonMediaBucket;
  readonly lessonMediaUploadBucket: LessonMediaUploadBucket;
  readonly publicMediaBucket: PublicMediaBucket;
  readonly mediaPipeline: MediaPipelineStack;
  /** The Stripe secrets; payout onboarding reads the API key. */
  readonly stripeSecrets: StripeSecrets;
  /** The only portal that calls instructor-api. */
  readonly instructorPortal: InstructorPortal;
  /** The stage's caption translation settings. @default translation on, up to nine languages a course */
  readonly captionTranslation?: CaptionTranslationSettings;
  /** The stage's course review settings. @default review required */
  readonly courseReview?: CourseReviewSettings;
}

/**
 * The tRPC API only instructors can call, plus every lesson-media and
 * transcode permission its procedures need. Grants name contentItem
 * operations; coursePreview's share their dedicated function (see
 * INSTRUCTOR_API_DEDICATED_FUNCTIONS) and so their grants.
 */
export class InstructorApiStack extends Stack {
  public readonly instructorApi: InstructorApi<InstructorApiIntegrations>;
  private readonly integrations: InstructorApiIntegrations;

  constructor(
    scope: Construct,
    id: string,
    {
      instructorApi: instructorApiConfig,
      identity,
      coreTable,
      lessonMediaBucket,
      lessonMediaUploadBucket,
      publicMediaBucket,
      mediaPipeline,
      stripeSecrets,
      instructorPortal,
      captionTranslation,
      courseReview,
      ...props
    }: InstructorApiStackProps,
  ) {
    super(scope, id, props);

    const {
      limits,
      props: apiProps,
      suppressLogGroupKmsRule,
    } = trpcApiProps(this, 'InstructorApi', instructorApiConfig);
    this.integrations = InstructorApi.defaultIntegrations(
      this,
      limits.functionOptions,
    ).build();

    this.instructorApi = new InstructorApi(this, 'InstructorApi', {
      integrations: this.integrations,
      identity,
      ...apiProps,
    });
    suppressLogGroupKmsRule();

    Object.values(this.integrations).forEach(({ handler }) => {
      coreTable.grantReadWriteData(handler);
      coreTable.bindSettings(handler);
    });

    // course.captionLanguages and course.updateCaptionLanguages report and
    // enforce the stage's caption translation settings. They're on the shared
    // router function, which needs no extra permission to read a setting.
    // contentItem.createVideoUrl and coursePreview.createVideoUrl report each
    // video's translation status from the same settings, on MediaUrl.
    for (const handler of [
      this.integrations['course.captionLanguages'].handler,
      this.privilegedHandler('contentItem.createVideoUrl'),
    ]) {
      addSetting(
        handler,
        'captionTranslation',
        'Settings',
        captionTranslationSetting(captionTranslation),
      );
    }

    // course.publish and course.submitForReview decide between publishing and
    // review from the stage setting; both are on the shared router function.
    addSetting(
      this.integrations['course.captionLanguages'].handler,
      'courseReview',
      'Settings',
      courseReviewSetting(courseReview),
    );

    this.bindMediaSettings(
      lessonMediaBucket,
      lessonMediaUploadBucket,
      publicMediaBucket,
    );
    this.grantLessonMediaAccess(lessonMediaBucket);
    this.grantLessonMediaUploadAccess(lessonMediaUploadBucket);
    for (const op of [
      'course.createImageUploadUrl',
      'course.updateImage',
      'profile.createPhotoUploadUrl',
      'profile.updatePhoto',
    ] as const) {
      publicMediaBucket.grantManageObjects(this.privilegedHandler(op));
    }
    for (const op of [
      'contentItem.createVideo',
      'contentItem.updateVideo',
    ] as const) {
      mediaPipeline.grantSubmitTranscodeJob(this.privilegedHandler(op));
    }
    for (const op of TRANSCODE_CANCEL_PROCEDURES) {
      mediaPipeline.grantCancelTranscodeJob(this.privilegedHandler(op));
    }
    // A replaced file's old version is retired by a scheduled cleanup (#102).
    mediaPipeline.grantScheduleCleanup(
      this.privilegedHandler('contentItem.updateFile'),
    );

    // The secrets are imported, so the grant lands on the function's role and
    // not on the Data stack's key policy (a cycle otherwise). Only the API
    // key is readable: no write, and no signing secret.
    const secrets = new ImportedStripeSecrets(
      this,
      'StripeSecrets',
      stripeSecrets,
    );
    const payouts = this.privilegedHandler('payout.startOnboarding');
    secrets.grantReadApiKey(payouts);
    payouts.addEnvironment(
      'STRIPE_API_KEY_SECRET_ARN',
      secrets.apiKey.secretArn,
    );

    this.instructorApi.restrictCorsTo(
      instructorPortal,
      ...localPortalOrigins('instructor'),
    );
  }

  // The deploy-time settings of the dedicated functions that read a bucket by
  // name, by group (see INSTRUCTOR_API_DEDICATED_FUNCTIONS): the functions of
  // a group are one function, so naming one operation of it names them all.
  private bindMediaSettings(
    lessonMediaBucket: LessonMediaBucket,
    lessonMediaUploadBucket: LessonMediaUploadBucket,
    publicMediaBucket: PublicMediaBucket,
  ) {
    // MediaUrl: only the CloudFront signing config.
    lessonMediaBucket.bindSettings(
      this.privilegedHandler('contentItem.createVideoUrl'),
    );
    // Media: both buckets, to read and write uploads, and (through the
    // mediaPipeline grants) the pipeline and the cleanup schedule.
    const media = this.privilegedHandler('contentItem.createVideo');
    lessonMediaBucket.bindSettings(media);
    lessonMediaUploadBucket.bindSettings(media);
    // CourseImage
    publicMediaBucket.bindSettings(
      this.privilegedHandler('course.updateImage'),
    );
  }

  // Every grant beyond the baseline (table) goes through this,
  // so a procedure missing from INSTRUCTOR_API_DEDICATED_FUNCTIONS fails
  // synth instead of silently handing its permissions to the shared router
  // function that serves every other instructor procedure.
  private privilegedHandler(op: keyof InstructorApiIntegrations & string) {
    return privilegedHandler(
      InstructorApi,
      'instructor-api',
      this.integrations,
      op,
    );
  }

  private grantLessonMediaAccess(lessonMediaBucket: LessonMediaBucket) {
    lessonMediaBucket.grantPut(
      this.privilegedHandler('contentItem.createVideoUploadUrl'),
    );
    for (const op of [
      'contentItem.createVideoUrl',
      'contentItem.createFileUrl',
    ] as const) {
      lessonMediaBucket.grantReadSigningKey(this.privilegedHandler(op));
    }
    // A file item's file is copied in from the upload bucket when it's saved,
    // and the copy deleted again if the save then fails (#102).
    for (const op of [
      'contentItem.createFile',
      'contentItem.updateFile',
    ] as const) {
      lessonMediaBucket.grantPut(this.privilegedHandler(op));
      lessonMediaBucket.grantDelete(this.privilegedHandler(op));
    }
    // An attached caption is read from the upload bucket and written here, and it
    // is deleted again if the save fails; a replaced or removed track's file is
    // deleted too.
    lessonMediaBucket.grantPut(
      this.privilegedHandler('contentItem.attachCaption'),
    );
    for (const op of [
      'contentItem.attachCaption',
      'contentItem.removeCaption',
    ] as const) {
      lessonMediaBucket.grantDelete(this.privilegedHandler(op));
    }
    // bestEffortDeleteContentItemVideos lists a ready item's
    // .../content-items/<id>/ prefix (manifest and segments) before deleting
    // it, so these need read (ListObjectsV2) as well as delete. Without it the
    // best-effort cleanup swallows the AccessDenied and orphans the HLS output.
    for (const op of [
      'contentItem.delete',
      'contentItem.updateVideo',
      ...CASCADE_DELETE_PROCEDURES,
    ] as const) {
      lessonMediaBucket.grantRead(this.privilegedHandler(op));
      lessonMediaBucket.grantDelete(this.privilegedHandler(op));
    }
  }

  private grantLessonMediaUploadAccess(
    lessonMediaUploadBucket: LessonMediaUploadBucket,
  ) {
    // Raw uploads land here, never behind CloudFront.
    for (const op of [
      'contentItem.createVideoUploadUrl',
      'contentItem.createFileUploadUrl',
      'contentItem.captionUploadUrl',
    ] as const) {
      lessonMediaUploadBucket.grantPut(this.privilegedHandler(op));
    }
    // Each checks its upload exists before using it; the file and caption
    // procedures then read it to copy it into the lesson media bucket.
    for (const op of [
      'contentItem.createVideo',
      'contentItem.updateVideo',
      'contentItem.createFile',
      'contentItem.updateFile',
      'contentItem.attachCaption',
    ] as const) {
      lessonMediaUploadBucket.grantRead(this.privilegedHandler(op));
    }
    // attachCaption deletes the upload once it's attached, or when it's
    // refused as not WebVTT or too large.
    lessonMediaUploadBucket.grantDelete(
      this.privilegedHandler('contentItem.attachCaption'),
    );
    // Which bucket a delete/replace targets depends on the content item's
    // status, so these handlers need delete on both buckets.
    for (const op of [
      'contentItem.delete',
      'contentItem.updateVideo',
      ...CASCADE_DELETE_PROCEDURES,
    ] as const) {
      lessonMediaUploadBucket.grantDelete(this.privilegedHandler(op));
    }
  }
}
