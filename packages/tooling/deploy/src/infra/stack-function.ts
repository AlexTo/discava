/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */

// The AWS CLI v2 pages `list-stack-resources` itself and applies `--query` to
// each page, so a `| [0]` in the query prints one line per page: `None` for a
// page without the function and the name for the page that has it. Take the
// first line that is a name.
export const parseFunctionName = (output: string): string | undefined =>
  output
    .split('\n')
    .map((line) => line.trim())
    .find((line) => line !== '' && line !== 'None');

// Finds the physical name of the Lambda function in a stack whose logical id
// starts with `logicalIdPrefix`, however many pages the stack's resources span.
export const findStackFunction = (
  aws: (...args: string[]) => string,
  stackName: string,
  logicalIdPrefix: string,
): string | undefined =>
  parseFunctionName(
    aws(
      'cloudformation',
      'list-stack-resources',
      '--stack-name',
      stackName,
      '--query',
      `StackResourceSummaries[?ResourceType=='AWS::Lambda::Function' && starts_with(LogicalResourceId,'${logicalIdPrefix}')].PhysicalResourceId`,
      '--output',
      'text',
    ),
  );
