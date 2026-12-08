/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

import { httpStatusOf } from './query-retry';

// What to tell people when an API answers with only an error code. Most
// errors carry a message written for people (e.g. "Restore the lesson before
// adding content to it"); these are for the ones that don't (#235).
const MESSAGES: Record<string, string> = {
  BAD_REQUEST:
    "Something in what you entered isn't valid. Check it and try again.",
  UNAUTHORIZED: 'Your session has ended. Sign in again to carry on.',
  FORBIDDEN: "You don't have permission to do that.",
  NOT_FOUND: "This doesn't exist, or is no longer available.",
  CONFLICT: 'This changed while you were working on it. Reload and try again.',
  PRECONDITION_FAILED: "This can't be done right now. Reload and try again.",
  TOO_MANY_REQUESTS: 'Too many requests. Wait a moment and try again.',
  INTERNAL_SERVER_ERROR:
    'Something went wrong on our side. Try again in a moment.',
};

const NETWORK_MESSAGE =
  "Couldn't reach Discava. Check your connection and try again.";

// A request that got no answer: browsers report it as a TypeError, or with
// one of these messages.
const isNetworkError = (error: unknown): boolean => {
  const isNoAnswer = (e: unknown): boolean =>
    e instanceof TypeError ||
    (e instanceof Error &&
      (e.message === 'Failed to fetch' ||
        e.message === 'Load failed' ||
        e.message.startsWith('NetworkError')));
  return (
    isNoAnswer(error) ||
    isNoAnswer((error as { cause?: unknown } | null)?.cause)
  );
};

const DEFAULT_MESSAGE = 'Something went wrong. Try again in a moment.';

// The code for an answer API Gateway gives itself (an expired session,
// throttling, a Lambda that failed to answer). Its body isn't tRPC's, so the
// error has no code and a message like "Unable to transform response from
// server"; only its status tells what happened (#1698).
const gatewayCodeOf = (error: unknown): string | undefined => {
  const status = httpStatusOf(error);
  if (status === undefined) {
    return undefined;
  }
  if (status >= 500) {
    return 'INTERNAL_SERVER_ERROR';
  }
  return { 401: 'UNAUTHORIZED', 403: 'FORBIDDEN', 429: 'TOO_MANY_REQUESTS' }[
    status
  ];
};

// The message to show for a failed API call: the API's own message when it
// wrote one, otherwise a sentence for its error code. A message that is just
// the code, or a list of validation issues (JSON), isn't one written for
// people.
export const apiErrorMessage = (
  error: unknown,
  fallback: string = DEFAULT_MESSAGE,
): string => {
  const code = (error as { data?: { code?: unknown } } | null)?.data?.code;
  const gatewayCode = code === undefined ? gatewayCodeOf(error) : undefined;
  if (gatewayCode !== undefined) {
    return MESSAGES[gatewayCode] ?? fallback;
  }
  if (code === undefined && isNetworkError(error)) {
    return NETWORK_MESSAGE;
  }
  if (code === 'INTERNAL_SERVER_ERROR') {
    return MESSAGES.INTERNAL_SERVER_ERROR;
  }
  const message = error instanceof Error ? error.message.trim() : '';
  const written =
    message !== '' &&
    message !== code &&
    !message.startsWith('[') &&
    !message.startsWith('{');
  if (written) {
    return message;
  }
  return (typeof code === 'string' && MESSAGES[code]) || fallback;
};
