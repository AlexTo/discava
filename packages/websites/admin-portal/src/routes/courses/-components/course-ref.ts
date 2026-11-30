/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

// The course a pasted student portal link (.../learn/<id>), instructor portal
// link (.../my-courses/<id>) or bare ID points at, or undefined.
export const parseCourseRef = (input: string): string | undefined => {
  const text = input.trim();
  if (text === '') {
    return undefined;
  }
  const bare = UUID.exec(text);
  if (bare && bare[0].length === text.length) {
    return text.toLowerCase();
  }
  let path: string;
  try {
    path = new URL(text).pathname;
  } catch {
    return undefined;
  }
  const segments = path.split('/').filter(Boolean);
  const at = segments.findIndex(
    (segment) => segment === 'learn' || segment === 'my-courses',
  );
  const id = at === -1 ? undefined : segments[at + 1];
  return id && UUID.test(id) && id.length === 36 ? id.toLowerCase() : undefined;
};
