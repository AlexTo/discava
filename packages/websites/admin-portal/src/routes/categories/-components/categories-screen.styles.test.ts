/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// The scanner the Tailwind Vite plugin uses to find class names in source:
// a class it doesn't find gets no CSS in the build.
const fromVitePlugin = createRequire(
  createRequire(import.meta.url).resolve('@tailwindcss/vite'),
);
const { Scanner } = fromVitePlugin('@tailwindcss/oxide') as {
  Scanner: new (
    options: object,
  ) => {
    scanFiles(files: { content: string; extension: string }[]): string[];
  };
};

describe('the Categories screen styles', () => {
  it('has a CSS rule for every small-screen class, so rows lay out as cards', () => {
    const content = readFileSync(
      resolve(import.meta.dirname, 'categories-screen.tsx'),
      'utf8',
    );
    const smallScreenClasses = [
      ...new Set(content.match(/max-sm:[\w-]*\[[^\]\s]*\]/g)),
    ];
    expect(smallScreenClasses).toContain(
      "max-sm:[grid-template-areas:'name_name'_'slug_slug'_'status_count'_'actions_actions']",
    );

    const found = new Scanner({}).scanFiles([{ content, extension: 'tsx' }]);

    expect(smallScreenClasses.filter((name) => !found.includes(name))).toEqual(
      [],
    );
  });
});
