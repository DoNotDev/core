// packages/core/types/src/auth/types.ts

/**
 * @fileoverview Authentication Types
 * @description Type definitions for authentication domain. Defines authentication partner types, user types, session types, and authentication-related interfaces.
 * Uses unified FeatureStatus enum for feature state management.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */

import type { ReactNode } from 'react';
import type { TokenStatus, UserRole } from './constants';
import type { AuthUser, SubscriptionClaims, UserSubscription } from './schemas';
import type { FeatureStatus, PageAuth } from '../common';
import type { AuthPartnerId } from '../partners/schemas';
import type { PartnerResult } from '../partners/types';

// Schema-derived types are exported by ./schemas via v.InferOutput under original names

/**
 * Authentication method type
 * 'popup' - Opens OAuth popup window (better for dev/localhost)
 * 'redirect' - Redirects to OAuth provider (better for production)
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type AuthMethod = 'redirect' | 'popup';

// Forward declarations for circular dependencies
/**
 * Email verification status type
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type EmailVerificationStatus = 'verified' | 'pending' | 'error';

/**
 * Email verification status constants
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export const EMAIL_VERIFICATION_STATUS = {
  VERIFIED: 'verified',
  PENDING: 'pending',
  ERROR: 'error',
} as const;

// =============================================================================
// Auth Partner Types (moved from partners)
// =============================================================================

/**
 * Auth partner result interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AuthPartnerResult extends PartnerResult {
  partnerId: AuthPartnerId;
  metadata?: Record<string, any>;
}

// =============================================================================
// Auth Partner State Constants
// =============================================================================

/**
 * Partner state constants - Single source of truth for partner states
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export const AUTH_PARTNER_STATE = {
  IDLE: 'idle',
  LOADING: 'loading',
  ERROR: 'error',
  AUTHENTICATED: 'authenticated',
} as const;

/**
 * Auth partner state type - simple string constants
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type AuthPartnerState =
  (typeof AUTH_PARTNER_STATE)[keyof typeof AUTH_PARTNER_STATE];

// =============================================================================
// Error Types
// =============================================================================

/**
 * Error type that supports Firebase errors and custom errors with code property
 * Note: DoNotDevError is avoided for account linking to preserve Firebase error codes
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type AuthError = (Error & { code?: string }) | null;

// =============================================================================
// Updated User Types - Subscription is now REQUIRED
// =============================================================================

/**
 * Contains authorization and user preference information
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface UserProfile {
  /** The user's unique identifier (matches AuthUser.id) */
  userId: string;

  /** The user's display name */
  displayName?: string;

  /** The user's email address */
  email?: string;

  /** The user's profile photo URL */
  photoURL?: string;

  /** Additional profile data */
  [key: string]: unknown;
}

/**
 * Factory function to create default user profile
 * @param userId - User ID for the profile
 * @returns Default user profile with minimal required fields
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export function createDefaultUserProfile(userId: string): UserProfile {
  return {
    userId,
    role: 'user',
    preferences: {},
    metadata: {},
  };
}

/**
 * Provides a unified interface for accessing all user data
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface UserContext {
  /** Core authentication data */
  auth: AuthUser;

  /** User profile information */
  profile: UserProfile;

  /** Subscription information */
  subscription: UserSubscription;
}

/**
 * Extends SubscriptionClaims with calculated or derived subscription status information.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface SubscriptionInfo extends SubscriptionClaims {
  /** Indicates if the subscription is currently active (typically based on subscriptionEnd) */
  isActive: boolean;

  /** Number of days remaining in the subscription, or null if not applicable */
  daysRemaining: number | null;

  /** Array of feature IDs available to the user based on their subscription */
  features: string[];
}

// =============================================================================
// Hook Result Types
// =============================================================================

/**
 * Result type for the useAuthPartner hook
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AuthPartnerHookResult {
  /** Current authentication state from the partner */
  partnerState: AuthPartnerState;

  /** Whether a connection operation is in progress */
  isConnecting: boolean;

  /** Whether the partner is currently connected */
  isConnected: boolean;

  /** Current error message, or null if no error */
  error: Error | null;

  /** Function to connect to this partner */
  connect: (options?: {
    redirectUri?: string;
    onSuccess?: (result: AuthPartnerResult) => void;
    onError?: (error: Error) => void;
  }) => Promise<void>;

  /** Function to disconnect from this partner */
  disconnect: () => Promise<boolean>;
}

/**
 * Result type for the useAuthCore hook
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AuthCoreHookResult {
  // Core state
  user: AuthUser | null;
  authenticated: boolean;
  loading: boolean;
  error: string | null;

  // Actions
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
  resetPassword: (email: string) => Promise<void>;
  updateProfile: (updates: Partial<AuthUser>) => Promise<void>;
}

/**
 * Result type for the useAuthToken hook
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AuthTokenHookResult {
  // Current token state
  token: string | null;
  status: TokenStatus;
  expiresAt: Date | null;

  // Actions
  refreshToken: () => Promise<string | null>;
  getAccessToken: () => Promise<string | null>;
}

/**
 * Result type for the useSubscription hook
 * NOTE: subscription is now always present
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface SubscriptionHookResult {
  // Subscription data - always present
  subscription: SubscriptionInfo;

  // Actions
  refreshSubscription: () => Promise<void>;
  hasFeature: (featureId: string) => boolean;
  hasTier: (requiredTier: string) => boolean;
}

/**
 * Result type for the useAdminCheck hook
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AdminCheckHookResult {
  isAdmin: boolean;
  isLoading: boolean;
}

/**
 * Result type for the useNetworkStatus hook
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface NetworkStatusHookResult {
  online: boolean;
  connectionType: string;
}

/**
 * Options for redirect behavior
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AuthRedirectOptions {
  /** If true, only allow admin users */
  adminOnly?: boolean;

  /** If true, require email verification */
  requireEmailVerification?: boolean;

  /** If true, require subscription */
  requireSubscription?: boolean;

  /** Redirect URL if conditions not met */
  redirectTo?: string;
}

/**
 * Result type for the useAuthRedirect hook
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AuthRedirectHookResult {
  authenticated: boolean;
  isAdmin: boolean;
  isEmailVerified: boolean;
  hasSubscription: boolean;
  shouldRedirect: boolean;
  redirectTo?: string;
}

/**
 * Result type for the useEmailVerification hook
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface EmailVerificationHookResult {
  // State
  isVerified: boolean;
  isLoading: boolean;
  error: string | null;

  // Actions
  sendVerificationEmail: () => Promise<void>;
  checkVerificationStatus: () => Promise<void>;
}

/**
 * Result type for the useFeatureAccess hook
 * NOTE: subscription is now always present
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface FeatureAccessHookResult {
  hasFeature: (featureId: string) => boolean;
  hasTier: (requiredTier: string) => boolean;
  subscription: SubscriptionInfo;
}

/**
 * Result type for the useFeature hook
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface FeatureHookResult {
  enabled: boolean;
}

/**
 * Result type for the useTierAccess hook
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface TierAccessHookResult {
  enabled: boolean;
}

// =============================================================================
// Feature & Tier Types
// =============================================================================

/**
 * Represents a feature that can be enabled or disabled for users,
 * often tied to a specific subscription tier.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface Feature {
  /** Unique identifier for the feature */
  id: string;

  /** Human-readable name for the feature */
  name: string;

  /** Description of what the feature does */
  description?: string;

  /** Whether the feature is currently enabled */
  enabled: boolean;

  /** Required subscription tier for this feature */
  requiredTier?: string;
}

// =============================================================================
// Provider Data Types
// =============================================================================

/**
 * Stores information specific to a user's identity from a particular authentication provider.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface UserProviderData {
  /** The unique identifier for the authentication provider (e.g., 'google.com') */
  providerId: string;

  /** The user's unique identifier within this provider */
  uid: string;

  /** The user's email address from this provider */
  email?: string | null;

  /** The user's display name from this provider */
  displayName?: string | null;

  /** The user's photo URL from this provider */
  photoURL?: string | null;

  /** The user's phone number from this provider */
  phoneNumber?: string | null;

  /** Additional provider-specific data */
  [key: string]: any;
}

// =============================================================================
// Claims Types
// =============================================================================

/**
 * Defines custom claims specifically for administrative users.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AdminClaims {
  /** Flag indicating if the user has administrative privileges */
  isAdmin: boolean;

  /** Optional role or permission level */
  role?: string;

  /** Optional department or team */
  department?: string;

  /** Additional admin-specific claims */
  [key: string]: any;
}

// =============================================================================
// Account Linking Types
// =============================================================================

/**
 * Information stored in sessionStorage for account linking flow
 * Firebase 12.3 stores credentials, we only store UI state
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AccountLinkingInfo {
  email: string;
  existingProvider: AuthPartnerId;
  newProvider: string;
  timestamp: number;
}

/**
 * Represents the outcome of an attempt to link an additional authentication provider.
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AccountLinkResult {
  /** Indicates whether the overall linking process was successful */
  success: boolean;

  /** The provider that was linked */
  provider: string;

  /** Error message if the linking failed */
  error?: string;

  /** Additional data about the linked account */
  data?: Record<string, any>;
}

// =============================================================================
// Store Types
// =============================================================================

/**
 * Authentication state interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AuthState {
  // Core auth state
  user: AuthUser | null;
  authenticated: boolean;
  userId: string | null;
  loading: boolean;
  error: AuthError;

  // User data
  userProfile: UserProfile | null;
  userSubscription: UserSubscription | null;

  // Simplified partner states - single enum per partner
  partnerStates: Record<AuthPartnerId, AuthPartnerState>;

  // Single error field for the most recent partner error
  // When a partner fails, its state becomes 'error' and details go here
  partnerError: {
    partnerId: AuthPartnerId;
    error: AuthError;
  } | null;

  // Email verification
  emailVerification: {
    status: EmailVerificationStatus;
    error?: string;
  };

  /**
   * Password reset recovery mode.
   * Set by provider when PASSWORD_RECOVERY event fires (Supabase)
   * or when oobCode is detected in URL (Firebase).
   * Components use this to show the "set new password" UI.
   */
  passwordResetPending: boolean;

  // Service reference for real data access
  authService: unknown;

  // ==========================================================================
  // Lifecycle State
  // ==========================================================================

  /**
   * Unified feature status - single source of truth for auth state.
   * Replaces deprecated boolean flags (initialized, authStateChecked).
   *
   * **Lifecycle timeline:**
   * 1. Store created → `status: 'initializing'` (show loader)
   * 2. Auth service init + first callback → `status: 'ready'` (normal operation)
   * 3. If feature disabled/unavailable → `status: 'degraded'` (protected routes redirect with error)
   * 4. If init fails → `status: 'error'` (protected routes redirect with error)
   *
   * **Guard behavior:**
   * - `degraded` + protected route → redirect to auth route with `?error=auth_unavailable`
   * - `error` + protected route → redirect to auth route with `?error=auth_error`
   * - `initializing` → show loader, don't redirect
   * - `ready` → perform normal auth checks
   *
   * @see FEATURE_STATUS for possible values
   */
  status: FeatureStatus;
}

/**
 * Authentication actions interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AuthActions {
  // Simplified partner management
  setPartnerState: (
    partnerId: AuthPartnerId,
    state: AuthPartnerState,
    error?: AuthError
  ) => void;
  getPartnerState: (partnerId: AuthPartnerId) => AuthPartnerState;
  clearAllPartnerStates: () => void;

  // Domain methods for auth state changes
  setAuthenticated: (
    user: AuthUser,
    subscription: UserSubscription,
    profile: UserProfile
  ) => void;
  setUnauthenticated: () => void;
  setAuthLoading: (loading: boolean) => void;
  setAuthError: (error: AuthError) => void;
  clearAuthError: () => void;

  // Lifecycle management
  /** Set unified status - single source of truth */
  setStatus: (status: FeatureStatus) => void;

  // Custom claims support (sync - for display only)
  getCustomClaim: (claim: string) => unknown;
  getCustomClaims: () => Record<string, unknown>;

  // Email verification
  emailVerification: {
    status: EmailVerificationStatus;
    error?: string;
  };

  // Password reset
  setPasswordResetPending: (pending: boolean) => void;

  // State management
  setLoading: (loading: boolean) => void;
  setError: (error: AuthError) => void;
  clearError: () => void;
  reset: () => void;

  // Service reference for real data access
  setAuthService: (authService: unknown) => void;

  // Local fallback methods (sync - from cached data)
  getCustomClaimLocal: (claim: string) => unknown;
  getCustomClaimsLocal: () => Record<string, unknown>;

  // Email verification actions
  setEmailVerificationStatus: (
    status: EmailVerificationStatus,
    error?: string
  ) => void;

  // User data management
  setUserProfile: (profile: UserProfile) => void;
  setUserSubscription: (subscription: UserSubscription) => void;
}

// =============================================================================
// Context Types
// =============================================================================

/**
 * Authentication context value interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AuthContextValue {
  // Core state
  /** The currently authenticated user object, or null if unauthenticated */
  user: AuthUser | null;

  /** Whether the user is currently authenticated */
  authenticated: boolean;

  /** Whether an authentication operation is in progress */
  loading: boolean;

  /** Current error message, or null if no error */
  error: string | null;

  /** The user's role */
  role: UserRole;

  /** The user's subscription information, or null if unauthenticated or not yet loaded */
  subscription: SubscriptionInfo | null;

  // Token state
  /** Current authentication token */
  token: string | null;

  /** Token status */
  tokenStatus: TokenStatus;

  /** When the token expires */
  tokenExpiresAt: Date | null;

  // Actions
  /** Sign in with email and password */
  signIn: (email: string, password: string) => Promise<void>;

  /** Sign up with email and password */
  signUp: (email: string, password: string) => Promise<void>;

  /** Sign out the current user */
  signOut: () => Promise<void>;

  /** Reset password for email */
  resetPassword: (email: string) => Promise<void>;

  /** Update user profile */
  updateProfile: (updates: Partial<AuthUser>) => Promise<void>;

  /** Refresh the authentication token */
  refreshToken: () => Promise<string | null>;

  /** Get the current access token */
  getAccessToken: () => Promise<string | null>;

  /** Check if user has a specific role */
  hasRole: (role: UserRole) => boolean;

  /** Check if user has access to a feature */
  hasFeature: (featureId: string) => boolean;

  /** Check if user has access to a tier */
  hasTier: (requiredTier: string) => boolean;
}

/**
 * Props for the AuthProvider component
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AuthProviderProps {
  /** Child components that will have access to the authentication context */
  children: ReactNode;
}

// =============================================================================
// Result Types
// =============================================================================

/**
 * Result of an authentication operation
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AuthResult {
  /** The authenticated user */
  user: AuthUser;

  /** Whether the operation was successful */
  success: boolean;

  /** Whether this is a new user (for sign-up operations) */
  isNewUser?: boolean;

  /** Error message if the operation failed */
  error?: string;
}
// =============================================================================
// Function Request/Response Types (from functions/auth.ts)
// =============================================================================

/**
 * Get user auth status response interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface GetUserAuthStatusResponse {
  userId: string;
  isAuthenticated: boolean;
  customClaims: Record<string, any>;
  hasClaims: boolean;
  claimCount: number;
}

/**
 * Get custom claims response interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface GetCustomClaimsResponse {
  claims: Record<string, any>;
  userId: string;
}

/**
 * Set custom claims response interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface SetCustomClaimsResponse {
  success: boolean;
  userId: string;
  claims: Record<string, any>;
}

/**
 * Remove custom claims response interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface RemoveCustomClaimsResponse {
  success: boolean;
  userId: string;
  removedClaims: string[];
  remainingClaims: Record<string, any>;
}

/**
 * One account of the auth backend, as listed for admins (`AuthProvider.listUsers`).
 * Read from the auth backend itself (Supabase `auth.admin.listUsers`, Firebase Admin
 * `listUsers`): no copy in an app table. Dates are ISO 8601 strings.
 *
 * @since 0.3.3
 */
export interface AuthUserSummary {
  /** Auth user ID (Supabase `auth.users.id`, Firebase `uid`) */
  id: string;
  email: string | null;
  /** When the address was confirmed; null while unconfirmed */
  emailConfirmedAt: string | null;
  createdAt: string;
  /** Last sign-in; null when the user never signed in */
  lastSignInAt: string | null;
  displayName: string | null;
}

/**
 * An OAuth client's (an agent's) request to act for the signed-in user, as the consent page
 * shows it (`AuthProvider.getOAuthConsent`). The name is the client's own claim: the page shows
 * where the answer goes (`redirectUri`) too, so a misleading name cannot hide it.
 *
 * @since 0.5.0
 */
export interface OAuthConsentRequest {
  /** The client's name, as it registered */
  clientName: string;
  /** Where the browser goes with the answer: the client's registered redirect URI */
  redirectUri: string;
}

/**
 * An OAuth client (an agent) the signed-in user allowed to act for them, as their account page
 * lists it (`AuthProvider.listOAuthGrants`). The name is the client's own claim; its site
 * (`clientUri`) is shown with it.
 *
 * @since 0.5.0
 */
export interface OAuthGrant {
  /** The client's id: what `revokeOAuthGrant` takes */
  clientId: string;
  /** The client's name, as it registered */
  clientName: string;
  /** The client's site, as it registered; null when it gave none */
  clientUri: string | null;
  /** When the user allowed it (ISO 8601) */
  grantedAt: string;
}

/**
 * Response of the admin-only `listAuthUsers` server function: every account.
 *
 * @since 0.3.3
 */
export interface ListAuthUsersResponse {
  users: AuthUserSummary[];
}

/**
 * Function to unsubscribe from auth state changes
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export type UnsubscribeFn = () => void;

// =============================================================================
// Provider Interface
// =============================================================================

/**
 * Optional metadata passed to signup methods.
 * Stored in provider-specific user metadata (Supabase `raw_user_meta_data`, Firebase user doc).
 */
export interface SignUpMetadata {
  /** ISO-8601 timestamp of GDPR consent acceptance */
  gdpr_consent_at?: string;
  /** Version identifier of the ToS document accepted */
  gdpr_tos_version?: string;
  /** Extensible for consumer-specific fields */
  [key: string]: unknown;
}

/**
 * Authentication provider interface
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AuthProvider {
  /**
   * Initialize the auth provider
   */
  initialize(): Promise<void>;

  /**
   * Get the current user
   */
  getCurrentUser(): Promise<AuthUser | null>;

  /**
   * Sign in with email and password
   */
  signInWithEmailAndPassword(
    email: string,
    password: string
  ): Promise<AuthUser>;

  /**
   * Sign up with email and password
   */
  createUserWithEmailAndPassword(
    email: string,
    password: string,
    metadata?: SignUpMetadata
  ): Promise<AuthUser>;

  /**
   * Sign out the current user
   */
  signOut(): Promise<void>;

  /**
   * Reset password for email
   */
  sendPasswordResetEmail(email: string): Promise<void>;

  /**
   * Update user profile
   */
  updateUserProfile(updates: Partial<AuthUser>): Promise<void>;

  /**
   * Get the current access token
   */
  getAccessToken(): Promise<string | null>;

  /**
   * Refresh the authentication token
   *
   * Throws on provider error (the failure reason must stay visible to callers).
   * Returns `null` only when there is no session or the auth state changed
   * during the refresh (result superseded), never to signal a provider error.
   */
  refreshToken(): Promise<string | null>;

  /**
   * Subscribe to auth state changes
   */
  onAuthStateChanged(callback: (user: AuthUser | null) => void): UnsubscribeFn;

  /**
   * Check if user has a specific role
   */
  hasRole(role: UserRole): Promise<boolean>;

  /**
   * Check if user has access to a feature
   */
  hasFeature(featureId: string): Promise<boolean>;

  /**
   * Check if user has access to a tier
   */
  hasTier(requiredTier: string): Promise<boolean>;

  // -------------------------------------------------------------------------
  // Extended API (useAuth / FirebaseAuth) — same semantics, AuthResult return
  // -------------------------------------------------------------------------

  signInWithEmail(email: string, password: string): Promise<AuthResult | null>;

  createUserWithEmail(
    email: string,
    password: string,
    metadata?: SignUpMetadata
  ): Promise<AuthResult | null>;

  signInWithPartner(
    partnerId: AuthPartnerId,
    method?: AuthMethod
  ): Promise<AuthResult | null>;

  linkWithPartner(
    partnerId: AuthPartnerId,
    method?: AuthMethod
  ): Promise<AuthResult | null>;

  signInWithGoogleCredential(credential: string): Promise<AuthResult | null>;

  updatePassword(newPassword: string): Promise<void>;

  /**
   * Verify a password reset code from the email callback link.
   * Returns the email address associated with the code.
   * @returns email address, or null if code is invalid/expired
   */
  verifyPasswordResetCode?(code: string): Promise<string | null>;

  /**
   * Confirm a password reset with the code from the email and the new password.
   * After success, user can sign in with the new password.
   */
  confirmPasswordReset?(code: string, newPassword: string): Promise<void>;

  /**
   * Get the password reset redirect path for this provider.
   * Used to build the redirect URL in password reset emails.
   */
  getPasswordResetRedirectUrl?(): string;

  /**
   * Send (again) the address-confirmation email.
   *
   * @param email - Address to confirm. Needed when nobody is signed in (sign-up with
   *   email confirmation leaves no session); providers that can only resend to the
   *   signed-in user ignore it.
   */
  sendEmailVerification(email?: string): Promise<void>;

  /**
   * Confirm a sign-up address with the code from the confirmation email (one-time
   * code), instead of the link. Success signs the user in: the provider keeps the
   * session and fires the auth state change.
   * Implemented by providers that send sign-up codes (Supabase: `verifyOtp`, type
   * `signup`); absent otherwise.
   *
   * @param email - The address that signed up
   * @param code - The code typed by the user
   * @returns The confirmed, signed-in user
   * @throws DoNotDevError (via `wrapAuthError`) on a wrong / expired code or a rate
   *   limit; the provider's code stays in `details.originalCode`
   * @since 0.3.3
   */
  verifyEmailCode?(email: string, code: string): Promise<AuthUser>;

  /**
   * Read an OAuth client's request to act for the signed-in user (the consent page, with the
   * `authorization_id` the auth server put in its URL). Implemented by providers whose auth is
   * an OAuth 2.1 authorization server (Supabase: `auth.oauth.getAuthorizationDetails`); absent
   * otherwise.
   *
   * @param authorizationId - The request's id
   * @returns The request; null when the user already allowed this client: the provider is
   *   sending the browser back to it
   * @throws DoNotDevError (via `wrapAuthError`) on an unknown or expired request
   * @since 0.5.0
   */
  getOAuthConsent?(authorizationId: string): Promise<OAuthConsentRequest | null>;

  /**
   * Allow the request: the provider sends the browser back to the client with a code.
   *
   * @param authorizationId - The request's id
   * @throws DoNotDevError (via `wrapAuthError`)
   * @since 0.5.0
   */
  approveOAuthConsent?(authorizationId: string): Promise<void>;

  /**
   * Refuse the request: the provider sends the browser back to the client with
   * `access_denied`.
   *
   * @param authorizationId - The request's id
   * @throws DoNotDevError (via `wrapAuthError`)
   * @since 0.5.0
   */
  denyOAuthConsent?(authorizationId: string): Promise<void>;

  /**
   * The OAuth clients (agents) the signed-in user allowed (Supabase:
   * `auth.oauth.listGrants`); absent for providers without an OAuth 2.1 server.
   *
   * @returns The grants, newest first
   * @throws DoNotDevError (via `wrapAuthError`; no session, server off)
   * @since 0.5.0
   */
  listOAuthGrants?(): Promise<OAuthGrant[]>;

  /**
   * Take back a grant (Supabase: `auth.oauth.revokeGrant`): the client's sessions end and its
   * tokens stop working at once.
   *
   * @param clientId - The grant's `clientId`
   * @throws DoNotDevError (via `wrapAuthError`)
   * @since 0.5.0
   */
  revokeOAuthGrant?(clientId: string): Promise<void>;

  sendSignInLinkToEmail(
    email: string,
    actionCodeSettings?: { url: string; handleCodeInApp: boolean }
  ): Promise<void>;

  signInWithEmailLink(
    email: string,
    emailLink?: string
  ): Promise<AuthResult | null>;

  isSignInWithEmailLink(emailLink?: string): boolean;

  getEmailVerificationStatus(): Promise<{ status: string }>;

  isEmailVerificationEnabled(): Promise<boolean>;

  reauthenticateWithPassword(password: string): Promise<void>;

  reauthenticateWithProvider(
    partnerId: AuthPartnerId,
    method?: AuthMethod
  ): Promise<void>;

  deleteAccount(password?: string): Promise<void>;

  /**
   * List every account of the auth backend (admin apps). The adapter calls its own
   * admin-only `listAuthUsers` server function (`@donotdev/functions`: Supabase
   * `createListAuthUsers`, Firebase `listAuthUsers`), which the app deploys; a
   * non-admin caller is refused by the server. Absent on providers without it.
   *
   * @returns All accounts, every page included
   * @throws DoNotDevError (via `wrapAuthError`) when the call fails or is refused
   * @since 0.3.3
   */
  listUsers?(): Promise<AuthUserSummary[]>;

  /**
   * Set session persistence (remember me) for the next sign-in.
   * Provider-specific: Firebase uses browserLocal/browserSession persistence,
   * Supabase uses persistent or session cookies.
   * Throws when this provider instance cannot honour it (see `supportsRememberMe`).
   *
   * @param remember - true for persistent session, false for session-only
   */
  setRememberMe?(remember: boolean): Promise<void>;

  /**
   * Whether `setRememberMe` works on this instance (e.g. Supabase only with the cookie
   * client). Omitted = it works whenever `setRememberMe` exists.
   */
  supportsRememberMe?(): boolean;

  /**
   * Signed-in state read synchronously from the request cookies, without the auth
   * service. Lets the server render, and the client's hydration pass, show the real
   * signed-in state before the provider has initialised.
   * Display only: never an authorisation decision (the cookie is not verified).
   * Implemented by providers that keep their session in cookies (Supabase via
   * `createBrowserClient`); absent otherwise.
   *
   * @param cookieHeader - The request's `Cookie` header (`a=1; b=2`)
   * @returns The snapshot (`user: null` = signed out), or `null` when the cookies
   *   cannot tell
   */
  readSessionSnapshot?(cookieHeader: string): AuthSessionSnapshot | null;
}

/**
 * Signed-in state known from the request cookies, before the auth provider has
 * initialised (see AuthProvider.readSessionSnapshot). Display only.
 *
 * @version 0.1.0
 * @since 0.1.50
 * @author AMBROISE PARK Consulting
 */
export interface AuthSessionSnapshot {
  /** The signed-in user, or `null` when signed out */
  user: AuthUser | null;
  /** Display-only access projection; omitted means unknown (legacy providers). */
  userSubscription?: UserSubscription | null;
  /**
   * The session's access token while it is still valid, else absent. Server render
   * only: lets CRUD reads run as the visitor (ICrudAdapter.forAccessToken), so the
   * HTML carries the visitor's own data. The database verifies the token; the
   * framework never trusts it for anything else.
   */
  accessToken?: string;
}

// =============================================================================
// Token Information
// =============================================================================

/**
 * Information about a token including its status and expiration
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface TokenInfo {
  /** The actual token string or null if not available */
  token: string | null;

  /** Current status of the token */
  status: TokenStatus;

  /** When the token expires, or null if not available */
  expiresAt: Date | null;

  /** When the token was last refreshed */
  lastRefreshed?: Date;

  /** Number of seconds until expiration */
  expiresIn?: number;
}

// =============================================================================
// Hook API Types
// =============================================================================

/**
 * Auth API type - complete interface for useAuth hook
 *
 * This interface defines all properties available through useAuth('propertyName').
 * Properties are categorized by their behavior:
 * - **State** (reactive): Re-renders when value changes
 * - **Methods** (stable): Never re-renders, always same reference
 * - **Computed** (derived): Re-renders when dependencies change
 *
 * @version 0.1.0
 * @since 0.0.1
 * @author AMBROISE PARK Consulting
 */
export interface AuthAPI {
  // ==========================================================================
  // STATE (from Zustand store) - REACTIVE
  // ==========================================================================

  user: AuthUser | null;
  userProfile: UserProfile | null;
  userSubscription: UserSubscription | null;
  loading: boolean;
  error: AuthError | null;
  emailVerification: { status: string; error?: string };
  passwordResetPending: boolean;
  partnerError: { partnerId: AuthPartnerId; error: string } | null;

  /**
   * Unified feature status - single source of truth for auth state.
   * Replaces deprecated boolean flags. See AuthState.status for detailed lifecycle.
   */
  status: FeatureStatus;

  // ==========================================================================
  // PARTNER STATE METHODS (from Zustand store) - REACTIVE
  // ==========================================================================

  getPartnerState: (partnerId: AuthPartnerId) => string;
  setPartnerState: (
    partnerId: AuthPartnerId,
    state: string,
    error?: string
  ) => void;

  // ==========================================================================
  // METHODS (stable references) - NEVER RE-RENDERS
  // ==========================================================================

  hasRole: (role: string) => Promise<boolean>;
  hasTier: (tier: string) => Promise<boolean>;
  hasFeature: (feature: string) => Promise<boolean>;
  getCustomClaims: () => Record<string, unknown>;
  getCustomClaim: (claim: string) => unknown;
  signInWithEmail: (
    email: string,
    password: string
  ) => Promise<AuthResult | null>;
  createUserWithEmail: (
    email: string,
    password: string,
    metadata?: SignUpMetadata
  ) => Promise<AuthResult | null>;
  signInWithPartner: (
    partnerId: AuthPartnerId,
    method?: string
  ) => Promise<AuthResult | null>;
  linkWithPartner: (
    partnerId: AuthPartnerId,
    method?: string
  ) => Promise<AuthResult | null>;
  signInWithGoogleCredential: (
    credential: string
  ) => Promise<AuthResult | null>;
  signOut: () => Promise<void>;
  sendPasswordResetEmail: (email: string) => Promise<void>;
  updatePassword: (newPassword: string) => Promise<void>;
  verifyPasswordResetCode: (code: string) => Promise<string | null>;
  confirmPasswordReset: (code: string, newPassword: string) => Promise<void>;
  sendEmailVerification: (email?: string) => Promise<void>;
  /**
   * Confirm a sign-up address with the emailed code; signs the user in. Throws when
   * the provider does not implement `AuthProvider.verifyEmailCode`.
   * @since 0.3.3
   */
  verifyEmailCode: (email: string, code: string) => Promise<AuthUser>;
  /**
   * The consent page's OAuth request (`AuthProvider.getOAuthConsent`); null when already
   * allowed (the browser is on its way back to the client). Throws when the provider does not
   * implement it.
   * @since 0.5.0
   */
  getOAuthConsent: (
    authorizationId: string
  ) => Promise<OAuthConsentRequest | null>;
  /**
   * Allow / refuse the consent page's OAuth request: the provider sends the browser back to
   * the client. Throw when the provider does not implement them.
   * @since 0.5.0
   */
  approveOAuthConsent: (authorizationId: string) => Promise<void>;
  denyOAuthConsent: (authorizationId: string) => Promise<void>;
  /**
   * The agents the signed-in user allowed (`AuthProvider.listOAuthGrants`), and taking one
   * back (`AuthProvider.revokeOAuthGrant`). Throw when the provider does not implement them.
   * @since 0.5.0
   */
  listOAuthGrants: () => Promise<OAuthGrant[]>;
  revokeOAuthGrant: (clientId: string) => Promise<void>;
  getEmailVerificationStatus: () => Promise<{ status: string }>;
  isEmailVerificationEnabled: () => Promise<boolean>;
  sendSignInLinkToEmail: (email: string, settings?: any) => Promise<void>;
  signInWithEmailLink: (
    email: string,
    link?: string
  ) => Promise<AuthResult | null>;
  isSignInWithEmailLink: (link?: string) => boolean;
  getCurrentUser: () => Promise<AuthUser | null>;
  reauthenticateWithPassword: (password: string) => Promise<void>;
  reauthenticateWithProvider: (
    partnerId: AuthPartnerId,
    method?: AuthMethod
  ) => Promise<void>;
  deleteAccount: (password?: string) => Promise<void>;
  /**
   * List every auth account (admin apps; the server refuses non-admins). Throws when
   * the provider does not implement `AuthProvider.listUsers`.
   * @since 0.3.3
   */
  listUsers: () => Promise<AuthUserSummary[]>;
  /** Choose persistent vs session-only for the next sign-in. Throws when unsupported. */
  setRememberMe: (remember: boolean) => Promise<void>;
  /** Whether the provider can honour `setRememberMe` (render the checkbox only then). */
  canRememberMe: () => boolean;

  // ==========================================================================
  // COMPUTED VALUES (derived from state) - REACTIVE
  // ==========================================================================

  isAuthenticated: boolean;
  userRole: string;
  userTier: string;

  // ==========================================================================
  // PROPERTY-BASED ACCESS CONTROL (2026 pattern)
  // ==========================================================================

  /**
   * Capability-based access control object.
   * Usage: `const can = useAuth('can'); if (can.edit('licenses')) { ... }`
   */
  can: CanAPI;

  // ==========================================================================
  // UTILITIES
  // ==========================================================================

  isAvailable: boolean;
}

/**
 * Capability-based access control API
 *
 * Provides granular permission checks based on resources and custom capabilities.
 * Permissions are derived from userProfile.permissions array (format: "resource:action")
 * and user role (admin bypasses all checks).
 *
 * @example
 * ```typescript
 * const can = useAuth('can');
 * if (can.view('dashboard')) { ... }
 * if (can.edit('licenses')) { ... }
 * if (can.perform('approve-budget', { amount: 5000 })) { ... }
 * ```
 *
 * @version 0.1.0
 * @since 0.0.3
 * @author AMBROISE PARK Consulting
 */
export interface CanAPI {
  /** Check if user can navigate to a route (replaces canAccess) */
  navigate: (config: PageAuth | false) => boolean;
  /** Check if user can view a resource */
  view: (resource: string) => boolean;
  /** Check if user can edit a resource */
  edit: (resource: string) => boolean;
  /** Check if user can delete a resource */
  delete: (resource: string) => boolean;
  /** Check if user can create a resource */
  create: (resource: string) => boolean;
  /** Check custom capability with optional context */
  perform: (action: string, context?: Record<string, any>) => boolean;
  /** Check if user has specific permission string */
  has: (permission: string) => boolean;
}
