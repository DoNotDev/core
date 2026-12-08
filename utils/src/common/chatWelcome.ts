// packages/core/utils/src/common/chatWelcome.ts

/**
 * @fileoverview The welcome step of a chatbot visitor
 * @description One rule, shared by the engine (where a conversation starts and `greeting`
 * replays), the release cut (each level's cut keeps its welcome) and the validator (every level
 * the bot uses resolves to one): the visitor's level's entry, else the nearest lower level's.
 *
 * @version 0.1.0
 * @since 0.3.3
 * @author AMBROISE PARK Consulting
 */

import { CHAT_AUDIENCES } from '@donotdev/types';
import type { ChatAudience, ChatWelcome } from '@donotdev/types';

/**
 * The welcome step of a level: its own entry, else the nearest lower level's.
 *
 * @param welcome - The tree's welcome steps (`ChatTree.welcome`)
 * @param level - The visitor's level
 * @returns Node id, or undefined when neither the level nor any lower one has an entry
 */
export function chatWelcomeNode(
  welcome: ChatWelcome,
  level: ChatAudience
): string | undefined {
  for (let index = CHAT_AUDIENCES.indexOf(level); index >= 0; index--) {
    const node = welcome[CHAT_AUDIENCES[index]!];
    if (node !== undefined) return node;
  }
  return undefined;
}
