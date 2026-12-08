/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// The notification types a producer can publish: the public contract of the
// notification pipeline. Adding a type is one entry here plus a test; nothing
// else changes. Producers publish through core-table's notification helpers,
// which build the stored title, body and link with buildNotification.

export type NotificationPortal = 'student' | 'instructor' | 'admin';

export type EmailPolicy = 'default-on' | 'default-off' | 'required' | 'never';

export interface NotificationType<P extends string = string> {
  /** Stable, '<area>.<event>'. */
  id: string;
  /** Settings label. */
  name: string;
  /** Settings text. */
  description: string;
  /** Required flat string params. */
  params: readonly P[];
  emailPolicy: EmailPolicy;
  /**
   * Who can receive it: `instructor` types are about courses the user
   * teaches and are only offered in settings to instructors and admins.
   * Leave out for a type every user can receive.
   */
  audience?: 'instructor';
  /**
   * This type's email follows the named type's setting, unsubscribe and
   * label. The named type exists, has none itself and has the same policy.
   */
  emailPreferenceType?: string;
  /** Pure and total over valid params. */
  build(params: Record<P, string>): {
    title: string;
    body: string;
    link: { portal: NotificationPortal; path: string };
    /** A second link for the email, in the same portal as `link`. */
    action?: { label: string; path: string };
  };
}

/** A producer's input was invalid: unknown type, bad param, bad key or time. */
export class NotificationInputError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'NotificationInputError';
  }
}

/** Longest param a title template embeds before the words that carry its meaning. */
const MAX_TITLE_PARAM_LENGTH = 60;

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' });

/**
 * `text` cut to at most `max` UTF-16 units, the last being an ellipsis. The cut
 * falls between whole characters (grapheme clusters), so an emoji is dropped
 * entirely rather than split into a lone surrogate.
 */
const truncate = (text: string, max: number): string => {
  if (text.length <= max) {
    return text;
  }
  let kept = '';
  for (const { segment } of graphemes.segment(text)) {
    if (kept.length + segment.length > max - 1) {
      break;
    }
    kept += segment;
  }
  return `${kept}…`;
};

/** Shortens a param inside a title so the words after it survive truncation. */
const inTitle = (text: string): string =>
  truncate(text, MAX_TITLE_PARAM_LENGTH);

const defineType = <P extends string>(type: NotificationType<P>) => type;

export const NOTIFICATION_TYPES: Record<string, NotificationType> = {
  'assignment.returned': defineType({
    id: 'assignment.returned',
    name: 'Assignment returned',
    description: 'An instructor returns your assignment submission.',
    params: ['courseId', 'lessonId', 'assignmentTitle', 'courseTitle'],
    emailPolicy: 'default-on',
    build: (p) => ({
      title: `Your assignment "${inTitle(p.assignmentTitle)}" was returned`,
      body: `Your submission to "${p.assignmentTitle}" in ${p.courseTitle} has been returned.`,
      link: {
        portal: 'student',
        path: `/learn/${p.courseId}/lesson/${p.lessonId}`,
      },
    }),
  }),
  'assignment.resubmission_requested': defineType({
    id: 'assignment.resubmission_requested',
    name: 'Resubmission requested',
    description: 'An instructor asks you to resubmit an assignment.',
    params: ['courseId', 'lessonId', 'assignmentTitle', 'courseTitle'],
    emailPolicy: 'default-on',
    build: (p) => ({
      title: `Resubmission requested: "${inTitle(p.assignmentTitle)}"`,
      body: `Your instructor asked you to resubmit "${p.assignmentTitle}" in ${p.courseTitle}.`,
      link: {
        portal: 'student',
        path: `/learn/${p.courseId}/lesson/${p.lessonId}`,
      },
    }),
  }),
  'assignment.grade_updated': defineType({
    id: 'assignment.grade_updated',
    name: 'Assignment grade updated',
    description: 'An instructor changes the grade of a returned assignment.',
    params: ['courseId', 'lessonId', 'assignmentTitle', 'courseTitle'],
    emailPolicy: 'default-on',
    build: (p) => ({
      title: `Your grade for "${inTitle(p.assignmentTitle)}" was updated`,
      body: `The grade for your submission to "${p.assignmentTitle}" in ${p.courseTitle} has changed.`,
      link: {
        portal: 'student',
        path: `/learn/${p.courseId}/lesson/${p.lessonId}`,
      },
    }),
  }),
  'assignment.submissions_received': defineType({
    id: 'assignment.submissions_received',
    audience: 'instructor',
    name: 'New assignment submissions',
    description:
      'Students submit work to an assignment in a course you teach (once a day per assignment).',
    params: ['courseId', 'contentItemId', 'assignmentTitle', 'courseTitle'],
    emailPolicy: 'default-off',
    build: (p) => ({
      title: `New submissions to "${inTitle(p.assignmentTitle)}"`,
      body: `Students have submitted work to "${p.assignmentTitle}" in ${p.courseTitle}.`,
      link: {
        portal: 'instructor',
        path: `/my-courses/${p.courseId}/assignments/${p.contentItemId}/submissions`,
      },
    }),
  }),
  'announcement.posted': defineType({
    id: 'announcement.posted',
    name: 'Course announcements',
    description: 'An instructor posts an announcement to a course you are in.',
    params: ['courseId', 'courseTitle', 'announcementTitle', 'excerpt'],
    emailPolicy: 'default-on',
    build: (p) => ({
      title: `${p.courseTitle}: ${p.announcementTitle}`,
      body: p.excerpt,
      link: { portal: 'student', path: `/learn/${p.courseId}/home` },
    }),
  }),
  'certificate.issued': defineType({
    id: 'certificate.issued',
    name: 'Certificates',
    description:
      'You earn a certificate, and one reminder to add it to your LinkedIn profile.',
    params: ['certificateId', 'courseTitle'],
    emailPolicy: 'default-on',
    build: (p) => ({
      title: `Your certificate for ${inTitle(p.courseTitle)} is ready`,
      body: `You completed ${p.courseTitle}. View your certificate, or add it to your LinkedIn profile so employers can see it.`,
      link: { portal: 'student', path: `/certificates/${p.certificateId}` },
      action: {
        label: 'Add to LinkedIn profile',
        path: `/certificates/${p.certificateId}/linkedin?source=issued-email`,
      },
    }),
  }),
  'course_review.approved': defineType({
    id: 'course_review.approved',
    audience: 'instructor',
    name: 'Course approved',
    description: 'An administrator approves a course you teach for publishing.',
    params: ['courseId', 'courseTitle'],
    emailPolicy: 'default-on',
    build: (p) => ({
      title: `${inTitle(p.courseTitle)} was approved and is published`,
      body: `An administrator approved ${p.courseTitle}. It is now open to learners.`,
      link: { portal: 'instructor', path: `/my-courses/${p.courseId}` },
    }),
  }),
  'course_review.changes_requested': defineType({
    id: 'course_review.changes_requested',
    audience: 'instructor',
    name: 'Course changes requested',
    description:
      'An administrator asks for changes to a course you submitted for review.',
    params: ['courseId', 'courseTitle', 'message'],
    emailPolicy: 'default-on',
    build: (p) => ({
      title: `Changes requested for ${inTitle(p.courseTitle)}`,
      body: `An administrator asked for changes to ${p.courseTitle}: ${p.message}`,
      link: { portal: 'instructor', path: `/my-courses/${p.courseId}` },
    }),
  }),
  'course_review.taken_down': defineType({
    id: 'course_review.taken_down',
    audience: 'instructor',
    name: 'Course taken down',
    description: 'An administrator takes down a course you teach.',
    params: ['courseId', 'courseTitle', 'message'],
    emailPolicy: 'default-on',
    build: (p) => ({
      title: `${inTitle(p.courseTitle)} was taken down`,
      body: `An administrator took down ${p.courseTitle}: ${p.message}`,
      link: { portal: 'instructor', path: `/my-courses/${p.courseId}` },
    }),
  }),
  'course_review.restored': defineType({
    id: 'course_review.restored',
    audience: 'instructor',
    name: 'Course restored',
    description: 'An administrator lifts the takedown of a course you teach.',
    params: ['courseId', 'courseTitle'],
    emailPolicy: 'default-on',
    build: (p) => ({
      title: `${inTitle(p.courseTitle)} was restored`,
      body: `An administrator lifted the takedown of ${p.courseTitle}.`,
      link: { portal: 'instructor', path: `/my-courses/${p.courseId}` },
    }),
  }),
  'certificate.revoked': defineType({
    id: 'certificate.revoked',
    name: 'Certificate revoked',
    description: 'A certificate you earned is revoked.',
    params: ['courseId', 'courseTitle', 'reason'],
    emailPolicy: 'default-on',
    build: (p) => ({
      title: `Your certificate for ${inTitle(p.courseTitle)} was revoked`,
      body: `Your certificate for ${p.courseTitle} is no longer valid. Reason: ${p.reason}.`,
      link: { portal: 'student', path: '/my-learning' },
    }),
  }),
  'certificate.restored': defineType({
    id: 'certificate.restored',
    name: 'Certificate restored',
    description: 'A certificate that was revoked is valid again.',
    params: ['courseId', 'courseTitle'],
    emailPolicy: 'default-on',
    build: (p) => ({
      title: `Your certificate for ${inTitle(p.courseTitle)} was restored`,
      body: `Your certificate for ${p.courseTitle} is valid again.`,
      link: { portal: 'student', path: '/my-learning' },
    }),
  }),
  'certificate.reminder': defineType({
    id: 'certificate.reminder',
    name: 'Certificate reminder',
    description:
      'One reminder to add your certificate to your LinkedIn profile.',
    params: ['certificateId', 'courseTitle'],
    emailPolicy: 'default-on',
    emailPreferenceType: 'certificate.issued',
    build: (p) => ({
      title: `Add your ${inTitle(p.courseTitle)} certificate to LinkedIn`,
      body: `Your certificate for ${p.courseTitle} isn't on your LinkedIn profile yet, as far as we can tell. Adding it takes one click.`,
      link: { portal: 'student', path: `/certificates/${p.certificateId}` },
      action: {
        label: 'Add to LinkedIn profile',
        path: `/certificates/${p.certificateId}/linkedin?source=reminder-email`,
      },
    }),
  }),
  'discussion.reply': defineType({
    id: 'discussion.reply',
    name: 'Discussion replies',
    description: 'Someone replies to your post in a lesson discussion.',
    params: ['courseId', 'lessonId', 'authorName', 'excerpt'],
    emailPolicy: 'default-on',
    build: (p) => ({
      title: `${p.authorName} replied to your post`,
      body: p.excerpt,
      link: {
        portal: 'student',
        path: `/learn/${p.courseId}/lesson/${p.lessonId}`,
      },
    }),
  }),
  'discussion.answered': defineType({
    id: 'discussion.answered',
    name: 'Answered questions',
    description: 'Someone marks an answer to your question in a lesson.',
    params: ['courseId', 'lessonId', 'authorName', 'excerpt'],
    emailPolicy: 'default-on',
    build: (p) => ({
      title: `${p.authorName} marked an answer to your question`,
      body: p.excerpt,
      link: {
        portal: 'student',
        path: `/learn/${p.courseId}/lesson/${p.lessonId}`,
      },
    }),
  }),
  'discussion.accepted': defineType({
    id: 'discussion.accepted',
    name: 'Accepted answers',
    description: 'Your reply in a lesson discussion is marked as the answer.',
    params: ['courseId', 'lessonId', 'excerpt'],
    emailPolicy: 'default-off',
    build: (p) => ({
      title: 'Your reply was marked as the answer',
      body: p.excerpt,
      link: {
        portal: 'student',
        path: `/learn/${p.courseId}/lesson/${p.lessonId}`,
      },
    }),
  }),
  'order.refunded': defineType({
    id: 'order.refunded',
    name: 'Refund completed',
    description: 'A refund of a course you bought has gone through.',
    params: ['courseTitle', 'courseId', 'amount'],
    emailPolicy: 'required',
    build: (p) => ({
      title: `Your refund for ${inTitle(p.courseTitle)} is complete`,
      body: `${p.amount} has been refunded for ${p.courseTitle}, and your access to the course has ended.`,
      link: { portal: 'student', path: `/learn/${p.courseId}` },
    }),
  }),
  'order.refund_failed': defineType({
    id: 'order.refund_failed',
    name: 'Refund failed',
    description: 'A refund of a course you bought has failed.',
    params: ['courseTitle', 'courseId'],
    emailPolicy: 'required',
    build: (p) => ({
      title: `Your refund for ${inTitle(p.courseTitle)} failed`,
      body: `Your refund failed; your access to ${p.courseTitle} is back. Contact support about your refund.`,
      link: { portal: 'student', path: `/learn/${p.courseId}` },
    }),
  }),
  'order.refund_failed_operator': defineType({
    id: 'order.refund_failed_operator',
    name: 'Refund failed',
    description:
      'A refund of a course you bought, made by the platform operator, has failed.',
    params: ['courseTitle', 'courseId'],
    emailPolicy: 'required',
    emailPreferenceType: 'order.refund_failed',
    build: (p) => ({
      title: `The refund for ${inTitle(p.courseTitle)} failed`,
      body: `The refund of your payment for ${p.courseTitle} did not go through, so your payment stands and your access is back. Contact support if you expected a refund.`,
      link: { portal: 'student', path: `/learn/${p.courseId}` },
    }),
  }),
  'order.refund_failed_repurchased': defineType({
    id: 'order.refund_failed_repurchased',
    name: 'Refund failed',
    description:
      'A refund of an earlier purchase of a course you bought again has failed.',
    params: ['courseTitle', 'courseId'],
    emailPolicy: 'required',
    emailPreferenceType: 'order.refund_failed',
    build: (p) => ({
      title: `Your refund for your earlier purchase of ${inTitle(p.courseTitle)} failed`,
      body: `Your refund for your earlier purchase of ${p.courseTitle} failed. Contact support to get your money back.`,
      link: { portal: 'student', path: `/learn/${p.courseId}` },
    }),
  }),
  'order.refund_failed_automatic': defineType({
    id: 'order.refund_failed_automatic',
    name: 'Refund failed',
    description:
      'The automatic refund of a payment for a course you could not get has failed.',
    params: ['courseTitle', 'courseId'],
    emailPolicy: 'required',
    emailPreferenceType: 'order.refund_failed',
    build: (p) => ({
      title: `Your refund for ${inTitle(p.courseTitle)} failed`,
      body: `Your payment for ${p.courseTitle} could not be delivered and its refund failed, so you have not been refunded. Contact support to get your money back.`,
      link: { portal: 'student', path: `/learn/${p.courseId}` },
    }),
  }),
  'review.received': defineType({
    id: 'review.received',
    audience: 'instructor',
    name: 'Course reviews',
    description: 'A student reviews one of your courses.',
    params: ['courseId', 'courseTitle', 'rating'],
    emailPolicy: 'default-off',
    build: (p) => ({
      title: `New review for ${inTitle(p.courseTitle)}`,
      body: `A student rated ${p.courseTitle} ${p.rating} out of 5.`,
      link: { portal: 'instructor', path: `/my-courses/${p.courseId}/reviews` },
    }),
  }),
};

export const MAX_TITLE_LENGTH = 120;
export const MAX_BODY_LENGTH = 500;
export const MAX_ACTION_LABEL_LENGTH = 60;

/**
 * Builds a notification's stored title, body and link from a type's params,
 * throwing NotificationInputError when the type is unknown or a required
 * param isn't a non-empty string. Params the type doesn't declare are
 * ignored.
 */
export const buildNotification = (
  type: string,
  params: Record<string, unknown>,
): {
  title: string;
  body: string;
  link: { portal: NotificationPortal; path: string };
  action?: { label: string; path: string };
} => {
  const entry = Object.hasOwn(NOTIFICATION_TYPES, type)
    ? NOTIFICATION_TYPES[type]
    : undefined;
  if (!entry) {
    throw new NotificationInputError(`Unknown notification type "${type}"`);
  }
  const declared: Record<string, string> = {};
  for (const name of entry.params) {
    const value = params[name];
    if (typeof value !== 'string' || value === '') {
      throw new NotificationInputError(
        `Notification type "${type}" needs a non-empty string param "${name}"`,
      );
    }
    declared[name] = value;
  }
  const { title, body, link, action } = entry.build(declared);
  return {
    title: truncate(title, MAX_TITLE_LENGTH),
    body: truncate(body, MAX_BODY_LENGTH),
    link,
    ...(action && {
      action: {
        label: truncate(action.label, MAX_ACTION_LABEL_LENGTH),
        path: action.path,
      },
    }),
  };
};
