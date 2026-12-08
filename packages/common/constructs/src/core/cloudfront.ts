/**
 * Copyright Discava Contributors. All Rights Reserved.
 * SPDX-License-Identifier: Apache-2.0
 */
import { CfnDistribution, Distribution } from 'aws-cdk-lib/aws-cloudfront';

/**
 * Finds the domain names associated with a CloudFront distribution.
 *
 * Includes the distribution's default `*.cloudfront.net` domain name plus any custom
 * domain names (aliases) configured on it.
 */
export const findCloudFrontDomainNames = (
  distribution: Distribution,
): string[] => {
  const cfnDistribution = distribution.node.defaultChild as CfnDistribution;
  const distributionConfig =
    cfnDistribution.distributionConfig as CfnDistribution.DistributionConfigProperty;
  return [distribution.domainName, ...(distributionConfig.aliases ?? [])];
};

/**
 * The domain users load the distribution from: its first alias (the one the
 * stack's portal URL uses), else its default `*.cloudfront.net` domain.
 */
export const findCloudFrontPrimaryDomainName = (
  distribution: Distribution,
): string => {
  const [defaultDomain, ...aliases] = findCloudFrontDomainNames(distribution);
  return aliases[0] ?? defaultDomain;
};
