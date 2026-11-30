/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
export const Pass = () => (
  <>
    <PendingButton pending={isPending}>Save</PendingButton>
    <Button disabled={isOpen}>Save</Button>
    <Input disabled={isPending} />
  </>
);
