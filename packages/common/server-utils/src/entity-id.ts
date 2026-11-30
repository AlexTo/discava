/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { z } from 'zod';

// Ids are lowercase UUIDv7s and ElectroDB lowercases key values, so a request
// that sends an id in another letter case still finds its record. A procedure
// that stored the id as sent would then keep a value that no later
// case-sensitive comparison matches. Lowercasing at the input boundary makes a
// different-case id behave exactly like the canonical one.
export const entityId = () => z.string().toLowerCase();
