/**
 * Authentication Context
 * Manages user authentication state, JWT tokens, and auth-related operations
 */

import React, { createContext, useContext, useState, useEffect } from "react";
import {
  getToken,
  setToken,
  clearToken,
  getUser,
  setUser,
  clearUser,
  logout as apiLogout,
  getLinkedInAuthUrl,
  exchangeLinkedInCode,
  getCurrentUser,
} from "auth/gateways/auth-api";
import { STORAGE_KEYS } from "../constants/storageKeys.js";

const AuthContext = createContext(null);

/**
 * AuthProvider - Wrap your app with this to provide auth context
 */
export function AuthProvider({ children }) {
  const [user, setUserState] = useState(null);
  const [token, setTokenState] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [error, setError] = useState(null);

  // Initialize auth state on mount
  useEffect(() => {
    const initializeAuth = async () => {
      try {
        const storedToken = await getToken();
        const storedUser = await getUser();

        if (storedToken && storedUser) {
          setTokenState(storedToken);
          setUserState(storedUser);
          setIsAuthenticated(true);
        } else {
          setIsAuthenticated(false);
        }
      } catch (err) {
        console.error("[Auth] Failed to initialize:", err);
        setError(err.message);
        setIsAuthenticated(false);
      } finally {
        setIsLoading(false);
      }
    };

    initializeAuth();
  }, []);

  // Listen for auth errors from API (401/403)
  useEffect(() => {
    const handleAuthError = async (event) => {
      console.warn("[Auth] Auth error detected:", event.detail);
      await handleLogout();
    };

    window.addEventListener("auth-error", handleAuthError);
    return () => window.removeEventListener("auth-error", handleAuthError);
  }, []);

  /**
   * Handle LinkedIn OAuth callback
   */
  const handleLinkedInCallback = async (code) => {
    try {
      setError(null);
      const response = await exchangeLinkedInCode(code);

      if (response.success && response.data) {
        setTokenState(response.data.token);
        setUserState(response.data.user);
        setIsAuthenticated(true);
        return response.data;
      }

      throw new Error(response.message || "Login failed");
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  /**
   * Login directly with an already-minted JWT and user object.
   *
   * Used when the OAuth flow lands on the backend (GET /api/auth/linkedin/callback),
   * the backend exchanges the code itself, and the success page hands the token
   * back to the extension via window.postMessage. No code-exchange round trip
   * needed on the frontend.
   */
  const loginWithToken = async ({ token: nextToken, user: nextUser }) => {
    try {
      setError(null);
      if (!nextToken || !nextUser) {
        throw new Error("Missing token or user");
      }
      // Persist to chrome.storage.local
      await setToken(nextToken);
      await setUser(nextUser);
      // Update React state — useSessions watches isAuthenticated and will
      // hydrate from the backend when it flips true.
      setTokenState(nextToken);
      setUserState(nextUser);
      setIsAuthenticated(true);
      return { token: nextToken, user: nextUser };
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  /**
   * Start LinkedIn OAuth flow
   */
  const startLinkedInLogin = async () => {
    try {
      setError(null);
      const response = await getLinkedInAuthUrl();

      if (response.data?.redirectUrl) {
        // Open LinkedIn auth URL in a new window
        return response.data.redirectUrl;
      }

      throw new Error("Failed to get LinkedIn auth URL");
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  /**
   * Logout and clear credentials
   */
  const handleLogout = async () => {
    try {
      setError(null);
      await apiLogout();
      setTokenState(null);
      setUserState(null);
      setIsAuthenticated(false);
      // Clear session data to prevent cross-account data leakage
      await clearSessionData();
    } catch (err) {
      console.error("[Auth] Logout error:", err);
      // Clear state anyway even if API call fails
      setTokenState(null);
      setUserState(null);
      setIsAuthenticated(false);
      // Clear session data even on error
      await clearSessionData().catch(() => {});
    }
  };

  const clearSessionData = async () => {
    return new Promise((resolve) => {
      chrome.storage.local.remove(
        [
          STORAGE_KEYS.SCHEMA_VERSION,
          STORAGE_KEYS.SESSIONS,
          STORAGE_KEYS.ACTIVE_SESSION_ID,
          STORAGE_KEYS.PROFILES_BY_SESSION,
          STORAGE_KEYS.SELECTION_BY_SESSION,
        ],
        resolve,
      );
    });
  };

  /**
   * Refresh user data from server
   */
  const refreshUser = async () => {
    try {
      const response = await getCurrentUser();
      if (response.data) {
        setUserState(response.data);
        await setUser(response.data);
        return response.data;
      }
    } catch (err) {
      console.error("[Auth] Failed to refresh user:", err);
      throw err;
    }
  };

  const value = {
    // State
    user,
    token,
    isAuthenticated,
    isLoading,
    error,

    // Actions
    startLinkedInLogin,
    handleLinkedInCallback,
    loginWithToken,
    handleLogout,
    refreshUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * useAuth hook - Use this in any component to access auth state and actions
 * @example
 * const { user, isAuthenticated, startLinkedInLogin } = useAuth();
 */
export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }

  return context;
}
