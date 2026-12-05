/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
export const Fail = () => <Button disabled={mutation.isPending}>Save</Button>;
export const FailSubmitting = () => <Button disabled={submitting}>Submit</Button>;
export const FailSaving = () => <Button type="button" disabled={isSaving}>Save</Button>;
