// packages/core/utils/src/common/chatRelease.ts

/**
 * @fileoverview The release a chatbot visitor reads
 * @description One pick, shared by the widget (its release query's rows) and the generate
 * function (the release rows the caller may read): of the latest version, the highest level.
 *
 * @version 0.1.0
 * @since 0.3.3
 * @author AMBROISE PARK Consulting
 */

import { CHAT_AUDIENCES } from '@donotdev/types';
import type { ChatRelease } from '@donotdev/types';

/**
 * The release a visitor reads among the rows they may read (their reached levels, their
 * language): of the latest version, the highest level. A level with no row (mapped after the
 * last publish) falls to the next level down.
 *
 * @param releases - Release rows the visitor may read
 * @returns The release, or null when none
 */
export function pickChatRelease(
  releases: readonly ChatRelease[]
): ChatRelease | null {
  let best: ChatRelease | null = null;
  for (const release of releases) {
    if (
      !best ||
      release.version > best.version ||
      (release.version === best.version &&
        CHAT_AUDIENCES.indexOf(release.audience) >
          CHAT_AUDIENCES.indexOf(best.audience))
    ) {
      best = release;
    }
  }
  return best;
}
