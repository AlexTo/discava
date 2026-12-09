/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
export const Fail = () => <div>{saved && <p role="status">Saved</p>}</div>;
export const FailTernary = () => (
  <div>{saved ? <span role="status">Saved</span> : null}</div>
);
