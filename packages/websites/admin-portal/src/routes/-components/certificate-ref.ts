/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

// The certificate ID in what was typed or pasted: a public certificate link
// (.../certificates/<id>) is reduced to its ID, anything else is returned
// trimmed, for the API to normalise case and dashes.
export const parseCertificateRef = (input: string): string => {
  const text = input.trim();
  let path: string;
  try {
    path = new URL(text).pathname;
  } catch {
    return text;
  }
  const segments = path.split('/').filter(Boolean);
  const at = segments.indexOf('certificates');
  const id = at === -1 ? undefined : segments[at + 1];
  return id ? decodeURIComponent(id).trim() : text;
};
