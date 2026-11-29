/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it } from 'vitest';
import { parseOutlineCourseIds } from './args.js';

describe('parseOutlineCourseIds', () => {
  it('takes each id once, ignoring the nx separator', () => {
    expect(parseOutlineCourseIds(['--', 'a', 'b', 'a'])).toEqual(['a', 'b']);
  });

  it('means every course when given none', () => {
    expect(parseOutlineCourseIds([])).toEqual([]);
    expect(parseOutlineCourseIds(['--'])).toEqual([]);
  });

  it('refuses something that is not an id', () => {
    expect(() => parseOutlineCourseIds(['ok', 'a/b'])).toThrow(/"a\/b"/);
  });
});
