/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
const date = new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium' });

const dateTime = new Intl.DateTimeFormat('en-AU', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** "22 Nov 2026, 8:43 am": the portal's one date-and-time format. */
export const formatDateTime = (value: string | number | Date) =>
  dateTime.format(new Date(value));

/** "22 Nov 2026": the portal's date-only format, never all-numeric. */
export const formatDate = (value: string | number | Date) =>
  date.format(new Date(value));
