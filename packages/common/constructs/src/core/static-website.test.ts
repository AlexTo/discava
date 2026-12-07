/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
// @vitest-environment node
// (CDK resolves asset paths from import.meta.url, which jsdom doesn't provide.)
import { App, Stack } from 'aws-cdk-lib';
import { Match, Template } from 'aws-cdk-lib/assertions';
import { mkdirSync, mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { describe, expect, it } from 'vitest';
import { StaticWebsite } from './static-website.js';

const setup = () => {
  const dir = mkdtempSync(join(tmpdir(), 'static-website-'));
  mkdirSync(join(dir, 'assets'));
  writeFileSync(join(dir, 'index.html'), '<html></html>');
  writeFileSync(join(dir, 'assets', 'app-abc.js'), '');
  const stack = new Stack(new App(), 'Stack', {
    env: { account: 'test-account', region: 'ap-southeast-2' },
  });
  new StaticWebsite(stack, 'Site', {
    websiteName: 'Test',
    websiteFilePath: dir,
    enableWaf: false,
  });
  return Template.fromStack(stack);
};

describe('StaticWebsite', { timeout: 30_000 }, () => {
  it('keeps the previous builds hashed assets when deploying', () => {
    const template = setup();
    const deployments = Object.values(
      template.findResources('Custom::CDKBucketDeployment'),
    ).map((r) => r.Properties);

    const pruning = deployments.filter((d) => d.Prune !== false);
    expect(pruning).toHaveLength(1);
    expect(pruning[0].Exclude).toContain('assets/*');
    expect(
      deployments.some(
        (d) => d.Prune === false && d.Include?.includes('assets/*'),
      ),
    ).toBe(true);
  });

  it('expires superseded asset versions, never the current files', () => {
    setup().hasResourceProperties('AWS::S3::Bucket', {
      LifecycleConfiguration: {
        Rules: Match.arrayWith([
          Match.objectLike({
            Prefix: 'assets/',
            ExpirationInDays: Match.absent(),
            NoncurrentVersionExpiration: { NoncurrentDays: 30 },
          }),
        ]),
      },
    });
  });
});
