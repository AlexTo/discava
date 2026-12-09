/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { describe, expect, it, vi } from 'vitest';
import { findStackFunction, parseFunctionName } from './stack-function.js';

describe('parseFunctionName', () => {
  it('returns the name from a single page', () => {
    expect(parseFunctionName('stage-CoreApi-SearchReindexABC\n')).toBe(
      'stage-CoreApi-SearchReindexABC',
    );
  });

  it('skips the None lines the CLI prints for pages without the function', () => {
    expect(
      parseFunctionName('None\nNone\nstage-CoreApi-SearchReindexABC'),
    ).toBe('stage-CoreApi-SearchReindexABC');
  });

  it('skips blank lines and None lines after the name', () => {
    expect(parseFunctionName('\nNone\nfn-1\nNone\n')).toBe('fn-1');
  });

  it('returns undefined when no page has the function', () => {
    expect(parseFunctionName('None\nNone\nNone')).toBeUndefined();
    expect(parseFunctionName('')).toBeUndefined();
  });
});

describe('findStackFunction', () => {
  it('queries the stack for the logical id prefix without a per-page [0]', () => {
    const aws = vi.fn().mockReturnValue('None\nfn-1');
    expect(findStackFunction(aws, 'stage-CoreApi', 'SearchReindex')).toBe(
      'fn-1',
    );
    const args = aws.mock.calls[0] as string[];
    expect(args.slice(0, 4)).toEqual([
      'cloudformation',
      'list-stack-resources',
      '--stack-name',
      'stage-CoreApi',
    ]);
    const query = args[args.indexOf('--query') + 1];
    expect(query).toContain("starts_with(LogicalResourceId,'SearchReindex')");
    expect(query).not.toContain('[0]');
  });

  it('returns undefined when the stack has no such function', () => {
    const aws = vi.fn().mockReturnValue('None\nNone');
    expect(findStackFunction(aws, 's', 'SearchReindex')).toBeUndefined();
  });
});
