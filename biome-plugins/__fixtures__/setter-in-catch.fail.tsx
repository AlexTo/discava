/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
export async function submit() {
  try {
    await save();
  } catch (error) {
    setDraft('');
  }
}
