// packages/core/stores/src/templates/overlayStore.ts

/**
 * @fileoverview Overlay store template
 * @description Zustand store for managing modals, sheets, and command dialogs
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import type { ReactNode } from 'react';

import type {
  Action,
  ModalActions,
  ModalState,
  RedirectOperation,
  RedirectOverlayActions,
  RedirectOverlayConfig,
  RedirectOverlayPhase,
  RedirectOverlayState,
} from '@donotdev/types';

import { createDoNotDevStore } from '../createDoNotDevStore';

/** Default timeout before showing cancel button (10 seconds) */
const DEFAULT_CANCEL_TIMEOUT = 10000;

/** Phase progression timings (ms) */
const PHASE_TIMINGS = {
  connecting: 0,
  preparing: 2000,
  redirecting: 5000,
} as const;

/**
 * Extended overlay actions interface
 */
interface ExtendedOverlayActions extends ModalActions, RedirectOverlayActions {
  /** Open a modal with content */
  openModal: (content: ReactNode) => void;
  /** Close the current modal */
  closeModal: () => void;
  /** Open a sheet */
  openSheet: () => void;
  /** Close the current sheet */
  closeSheet: () => void;
  /** Open the command dialog (GlobalGoTo) with optional initial search value */
  openCommandDialog: (initialSearch?: string) => void;
  /** Close the command dialog (GlobalGoTo) */
  closeCommandDialog: () => void;
  /** Open the assistant chat panel (closes nothing else: the other overlays close it). */
  openChat: () => void;
  /**
   * Open the assistant chat panel and press `action` in it ("Report a problem" on an order's page):
   * the chat runs it once it is ready, as a press of its own button.
   */
  startChat: (action: Action) => void;
  /** The chat took the action `startChat` left, or closed before it could. */
  clearChatStart: () => void;
  /** Close the assistant chat panel (its conversation is kept by the chat itself). */
  closeChat: () => void;
  /**
   * Set by the chat: whether its panel is docked beside the page (desktop) rather than over it
   * (phone, full screen). Navigation (`closeAll`) keeps a docked chat open.
   */
  setChatDocked: (docked: boolean) => void;
  /** Close all overlays (modals, sheets, command dialog; the chat unless docked): navigation cleanup */
  closeAll: () => void;
}

/**
 * Overlay state interface
 */
interface OverlayState extends ModalState, RedirectOverlayState {
  /** Whether a sheet is currently open */
  isSheetOpen: boolean;
  /** Whether the command dialog (GlobalSearch) is currently open */
  isCommandDialogOpen: boolean;
  /** Initial search value to pass to command dialog */
  commandDialogInitialSearch?: string;
  /**
   * Whether the assistant chat panel (`@donotdev/ai` ChatBot) is open. One chat per app. The chat
   * gives way to everything else: opening a modal, sheet or the command dialog closes it, and so
   * does navigation (`closeAll`) unless the panel is docked beside the page (`isChatDocked`:
   * desktop), owner 2026-12-01: a result opened from the chat keeps the conversation beside it.
   */
  isChatOpen: boolean;
  /** Whether the chat panel is docked beside the page (desktop), set by the chat (`setChatDocked`). */
  isChatDocked: boolean;
  /** The action `startChat` left for the chat to press, until it is ready. */
  chatStart: Action | null;
}

/**
 * Overlay store for managing all overlay types (modals, sheets, etc.)
 *
 * **Architecture:**
 * This store provides centralized overlay management for the application.
 * It handles modal state, sheet state, and provides a simple API for
 * opening and closing overlays throughout the application.
 *
 * **State Management:**
 * - `isOpen`: Whether a modal is currently open
 * - `content`: The React content to display in the modal
 * - `isSheetOpen`: Whether a sheet is currently open
 * - `isCommandDialogOpen`: Whether the command dialog (GlobalGoTo) is currently open
 * - `isChatOpen`: Whether the assistant chat panel is open (closed by every other overlay, and by navigation unless docked)
 * - `isChatDocked`: Whether the chat panel is docked beside the page (desktop): navigation keeps it open
 * - `isReady`: Store initialization state
 *
 * **Integration Points:**
 * - Modal components that subscribe to this store
 * - Sheet components that subscribe to this store
 * - Application components that need to show overlays
 * - Framework overlay system integration
 * - Navigation cleanup (automatically closes all overlays)
 *
 * **Performance Features:**
 * - Efficient state updates with minimal re-renders
 * - Automatic cleanup when overlays are closed
 * - Zustand optimization for state management
 *
 * **SSR Compatibility:**
 * - Initializes with safe default values
 * - No client-only dependencies in store definition
 * - Hydration-safe state transitions
 *
 * @example
 * ```tsx
 * // Open a modal
 * const openModal = useOverlayStore((state) => state.openModal);
 * openModal(<MyModalContent />);
 *
 * // Close modal
 * const closeModal = useOverlayStore((state) => state.closeModal);
 * closeModal();
 *
 * // Open/close sheet
 * const isSheetOpen = useOverlayStore((state) => state.isSheetOpen);
 * const openSheet = useOverlayStore((state) => state.openSheet);
 * const closeSheet = useOverlayStore((state) => state.closeSheet);
 *
 * // Open/close command dialog (GlobalGoTo)
 * const isCommandDialogOpen = useOverlayStore((state) => state.isCommandDialogOpen);
 * const openCommandDialog = useOverlayStore((state) => state.openCommandDialog);
 * const closeCommandDialog = useOverlayStore((state) => state.closeCommandDialog);
 *
 * // Open the assistant chat from anywhere (e.g. a "Help" button)
 * const openChat = useOverlayStore((state) => state.openChat);
 * openChat();
 *
 * // Close all overlays (useful for navigation cleanup)
 * const closeAll = useOverlayStore((state) => state.closeAll);
 * closeAll();
 * ```
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export const useOverlayStore = createDoNotDevStore<
  OverlayState & ExtendedOverlayActions
>({
  name: 'overlay',
  createStore: (set, get) => ({
    // Modal state
    isOpen: false,
    content: null,
    isSheetOpen: false,
    isCommandDialogOpen: false,
    commandDialogInitialSearch: undefined,
    isChatOpen: false,
    isChatDocked: false,
    chatStart: null,
    // Redirect overlay state
    isRedirectOverlayOpen: false,
    redirectOperation: null,
    redirectPhase: 'connecting',
    showCancelButton: false,
    redirectConfig: null,
    redirectStartTime: null,

    /**
     * Open a modal with the specified content
     *
     * Sets the modal to open state and displays the provided React content.
     * The content will be rendered by modal components that subscribe to
     * this store.
     *
     * @param content - The React content to display in the modal
     *
     * @example
     * ```tsx
     * const openModal = useOverlayStore((state) => state.openModal);
     *
     * // Open modal with custom content
     * openModal(
     *   <div>
     *     <h2>Confirm Action</h2>
     *     <p>Are you sure you want to proceed?</p>
     *     <button onClick={handleConfirm}>Confirm</button>
     *   </div>
     * );
     * ```
     */
    openModal: (content: ReactNode) => {
      set({ isOpen: true, content, isChatOpen: false });
    },

    /**
     * Close the current modal
     *
     * Closes the modal and clears the content. This will trigger
     * modal components to hide and clean up any resources.
     *
     * @example
     * ```tsx
     * const closeModal = useOverlayStore((state) => state.closeModal);
     *
     * // Close modal programmatically
     * closeModal();
     *
     * // Or close on user action
     * <button onClick={closeModal}>Close</button>
     * ```
     */
    closeModal: () => {
      set({ isOpen: false, content: null });
    },

    /**
     * Open a sheet
     *
     * Sets the sheet to open state. Used by MergedBar components
     * and other sheet-based navigation.
     *
     * @example
     * ```tsx
     * const openSheet = useOverlayStore((state) => state.openSheet);
     * openSheet();
     * ```
     */
    openSheet: () => {
      set({ isSheetOpen: true, isChatOpen: false });
    },

    /**
     * Close the current sheet
     *
     * Closes the sheet. Used by MergedBar components and navigation cleanup.
     *
     * @example
     * ```tsx
     * const closeSheet = useOverlayStore((state) => state.closeSheet);
     * closeSheet();
     * ```
     */
    closeSheet: () => {
      set({ isSheetOpen: false });
    },

    /**
     * Open the command dialog (GlobalGoTo)
     *
     * Opens the navigation command palette triggered by Cmd+K / Ctrl+K.
     * Used by GlobalGoTo component for keyboard navigation.
     *
     * @param initialSearch - Optional initial search value to populate dialog
     *
     * @example
     * ```tsx
     * const openCommandDialog = useOverlayStore((state) => state.openCommandDialog);
     * openCommandDialog();
     * openCommandDialog('dashboard'); // Open with initial search
     * ```
     */
    openCommandDialog: (initialSearch?: string) => {
      set({
        isCommandDialogOpen: true,
        commandDialogInitialSearch: initialSearch,
        isChatOpen: false,
      });
    },

    /**
     * Close the command dialog (GlobalGoTo)
     *
     * Closes the navigation command palette and clears initial search.
     * Used by GlobalGoTo component and navigation cleanup.
     *
     * @example
     * ```tsx
     * const closeCommandDialog = useOverlayStore((state) => state.closeCommandDialog);
     * closeCommandDialog();
     * ```
     */
    closeCommandDialog: () => {
      set({
        isCommandDialogOpen: false,
        commandDialogInitialSearch: undefined,
      });
    },

    /**
     * Open the assistant chat panel
     *
     * Read by the `@donotdev/ai` ChatBot widget (one per app). Apps open the chat from anywhere
     * with it (a "Help" button). Opening a modal, a sheet or the command dialog closes the chat,
     * and so does navigation (`closeAll`): the chat never stacks with another overlay.
     *
     * @example
     * ```tsx
     * const openChat = useOverlayStore((state) => state.openChat);
     * <Button onClick={openChat}>Help</Button>
     * ```
     */
    openChat: () => {
      set({ isChatOpen: true });
    },

    /**
     * Open the assistant chat panel on an action of its own, from a page
     *
     * @example
     * ```tsx
     * const startChat = useOverlayStore((state) => state.startChat);
     * <Button onClick={() => startChat({ name: 'problem', arguments: { purchase: order.id } })}>
     *   {t('reportProblem')}
     * </Button>
     * ```
     */
    startChat: (action: Action) => {
      set({ isChatOpen: true, chatStart: action });
    },

    clearChatStart: () => {
      set({ chatStart: null });
    },

    /**
     * Close the assistant chat panel
     *
     * The conversation is kept by the chat itself; reopening shows it as it was.
     */
    setChatDocked: (docked: boolean) => {
      set({ isChatDocked: docked });
    },

    closeChat: () => {
      set({ isChatOpen: false });
    },

    /**
     * Show the redirect overlay
     *
     * Displays a fullscreen overlay during redirect operations (Stripe checkout,
     * OAuth flows, etc.). Handles phase progression and cancel button timing.
     *
     * @param operation - The redirect operation type (e.g., 'stripe-checkout', 'oauth-google')
     * @param config - Optional configuration overrides
     *
     * @example
     * ```tsx
     * const showRedirectOverlay = useOverlayStore((state) => state.showRedirectOverlay);
     *
     * // Show overlay for Stripe checkout
     * showRedirectOverlay('stripe-checkout');
     *
     * // Show overlay with custom config
     * showRedirectOverlay('stripe-checkout', {
     *   title: 'Custom Title',
     *   cancelTimeout: 15000,
     * });
     * ```
     */
    showRedirectOverlay: (
      operation: RedirectOperation,
      config?: RedirectOverlayConfig
    ) => {
      const startTime = Date.now();
      const cancelTimeout = config?.cancelTimeout ?? DEFAULT_CANCEL_TIMEOUT;

      set({
        isRedirectOverlayOpen: true,
        redirectOperation: operation,
        redirectPhase: 'connecting',
        showCancelButton: false,
        redirectConfig: config ?? null,
        redirectStartTime: startTime,
      });

      // Phase progression timers (managed by component, but store tracks state)
      // These will be handled by the RedirectOverlay component via useEffect
    },

    /**
     * Hide the redirect overlay
     *
     * Hides the overlay and resets all redirect-related state.
     * Called when redirect completes, fails, or user cancels.
     *
     * @example
     * ```tsx
     * const hideRedirectOverlay = useOverlayStore((state) => state.hideRedirectOverlay);
     *
     * // Hide on error
     * try {
     *   await redirectToCheckout();
     * } catch (error) {
     *   hideRedirectOverlay();
     *   showError(error);
     * }
     * ```
     */
    hideRedirectOverlay: () => {
      set({
        isRedirectOverlayOpen: false,
        redirectOperation: null,
        redirectPhase: 'connecting',
        showCancelButton: false,
        redirectConfig: null,
        redirectStartTime: null,
      });
    },

    /**
     * Set the redirect phase (internal use by RedirectOverlay component)
     *
     * @param phase - The new phase
     * @internal
     */
    setRedirectPhase: (phase: RedirectOverlayPhase) => {
      set({ redirectPhase: phase });
    },

    /**
     * Set whether cancel button should be shown (internal use)
     *
     * @param show - Whether to show cancel button
     * @internal
     */
    setShowCancelButton: (show: boolean) => {
      set({ showCancelButton: show });
    },

    /**
     * Close all overlays (modals, sheets, command dialogs, assistant chat)
     *
     * Useful for navigation cleanup - automatically closes all overlays
     * when navigating to a new route. A chat docked beside the page (desktop, `isChatDocked`)
     * stays open: the visitor reads the page it opened with the conversation beside it.
     *
     * @example
     * ```tsx
     * const closeAll = useOverlayStore((state) => state.closeAll);
     *
     * // Close all overlays on navigation
     * navigate('/new-page');
     * closeAll();
     * ```
     */
    closeAll: () => {
      set({
        isOpen: false,
        content: null,
        isSheetOpen: false,
        isCommandDialogOpen: false,
        commandDialogInitialSearch: undefined,
        isChatOpen: get().isChatOpen && get().isChatDocked,
      });
    },
  }),
  initialize: async () => {
    return true;
  },
});

/**
 * Overlay API type - complete interface for useOverlay
 *
 * Maps each property of OverlayState & ExtendedOverlayActions to its value type
 * for fine-grained selectors. Components only subscribe to the specific property they need.
 *
 * @example
 * ```typescript
 * // Subscribe only to modal open state
 * const isOpen = useOverlay('isOpen');
 *
 * // Subscribe only to showRedirectOverlay method
 * const showRedirectOverlay = useOverlay('showRedirectOverlay');
 *
 * // Subscribe only to redirect overlay state
 * const isRedirectOverlayOpen = useOverlay('isRedirectOverlayOpen');
 * ```
 */
export type OverlayAPI = OverlayState & ExtendedOverlayActions;

/**
 * Hook for accessing overlay state and actions
 * Fine-grained selectors - subscribe only to the property you need
 *
 * @param key - Property key from OverlayAPI to subscribe to
 * @returns The value of the requested property
 *
 * @example
 * ```typescript
 * // Subscribe only to modal open state
 * const isOpen = useOverlay('isOpen');
 *
 * // Subscribe only to showRedirectOverlay method
 * const showRedirectOverlay = useOverlay('showRedirectOverlay');
 * showRedirectOverlay('stripe-checkout');
 *
 * // Subscribe only to redirect overlay state
 * const isRedirectOverlayOpen = useOverlay('isRedirectOverlayOpen');
 * ```
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export function useOverlay<K extends keyof OverlayAPI>(key: K): OverlayAPI[K] {
  return useOverlayStore((state) => state[key]);
}
