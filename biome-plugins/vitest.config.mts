/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { defineConfig } from 'vitest/config';

export default defineConfig({
  root: import.meta.dirname,
  cacheDir: '../node_modules/.vite/biome-plugins',
  test: {
    name: 'biome-plugins',
    watch: false,
    environment: 'node',
    include: ['*.test.ts'],
    reporters: ['default'],
  },
});
