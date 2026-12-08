/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
const dateTime = new Intl.DateTimeFormat('en-AU', {
  dateStyle: 'medium',
  timeStyle: 'short',
});

/** "22 Nov 2026, 8:43 am": the portal's one date-and-time format. */
export const formatDateTime = (value: string | number | Date) =>
  dateTime.format(new Date(value));
