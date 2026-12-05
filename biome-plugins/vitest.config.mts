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
    // Each test starts Biome, which takes over 5s on a busy CI runner.
    testTimeout: 30_000,
    include: ['*.test.ts'],
    reporters: ['default'],
  },
});
