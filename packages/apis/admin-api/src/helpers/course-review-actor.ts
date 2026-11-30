/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import type { CoreTable, CourseReviewActor } from '@discava/core-table';

interface Caller {
  sub: string;
  username?: string;
  email?: string;
}

// Who the caller is on a review event: their name from their user record, as
// the history shows them, else what the token says. On a deployed stage the
// access token's username is the Cognito `sub`, so the record comes first.
export const adminReviewActor = async (
  coreTable: CoreTable,
  user: Caller,
): Promise<CourseReviewActor> => {
  const { data } = await coreTable.entities.user.get({ userId: user.sub }).go();
  const name = `${data?.givenName ?? ''} ${data?.familyName ?? ''}`.trim();
  return {
    id: user.sub,
    name: name || (user.username ?? user.email ?? user.sub),
    role: 'admin',
  };
};
