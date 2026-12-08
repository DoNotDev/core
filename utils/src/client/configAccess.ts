// packages/core/utils/src/client/configAccess.ts

/**
 * @fileoverview Cross-platform config access utilities
 * @description Provides unified access to DnDev config data across Vite and Next.js platforms
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import { getDndevConfig } from './configUtils';
import { detectPlatformInfo } from './platformDetection';

// Re-export for backward compatibility
export { getDndevConfig };

/**
 * Get config source information
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export function getConfigSource(): {
  platform: string;
  source: string;
  available: boolean;
} {
  const platformInfo = detectPlatformInfo();
  const config = getDndevConfig();

  if (config) {
    const source = 'globalThis._DNDEV_CONFIG_';

    return {
      platform: platformInfo.platform,
      source,
      available: true,
    };
  }

  return {
    platform: platformInfo.platform,
    source: 'not available',
    available: false,
  };
}
