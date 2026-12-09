/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
const dateOnly = new Intl.DateTimeFormat('en-AU', { dateStyle: 'medium' });
const dateAndTime = new Intl.DateTimeFormat('en-AU', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

// A date for people, whatever the browser's locale: "5 Dec 2026".
export const formatDate = (value: string | number | Date): string =>
  dateOnly.format(new Date(value));

// A date and time: "5 Dec 2026, 8:06 pm".
export const formatDateTime = (value: string | number | Date): string =>
  dateAndTime.format(new Date(value));
