/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
export const search = (client: Client, body: object, timeout: number) =>
  client.search({ index: 'courses', body }, { requestTimeout: timeout, maxRetries: 0 });
