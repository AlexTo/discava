/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

// The value stored under `key`, ignoring anything inherited from
// Object.prototype: ids are free strings, so `record['constructor']` would
// otherwise answer a function.
export function ownValue<T>(
  record: Record<string, T>,
  key: string,
): T | undefined;
export function ownValue<T>(
  record: Record<string, T>,
  key: string,
  fallback: NoInfer<T>,
): T;
export function ownValue<T>(
  record: Record<string, T>,
  key: string,
  fallback?: T,
): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : fallback;
}
