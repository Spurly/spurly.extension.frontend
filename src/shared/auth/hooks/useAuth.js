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
  login as apiLogin,
  register as apiRegister,
  requestSignupOtp as apiRequestSignupOtp,
  verifySignupOtp as apiVerifySignupOtp,
  requestPasswordReset as apiRequestPasswordReset,
  resetPassword as apiResetPassword,
  getCurrentUser,
} from "../gateways/auth-api";
import { STORAGE_KEYS } from "shared/constants/storageKeys";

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
    const handleAuthError = async () => {
      await handleLogout();
    };

    window.addEventListener("auth-error", handleAuthError);
    return () => window.removeEventListener("auth-error", handleAuthError);
  }, []);

  /**
   * Login with email and password.
   * The gateway persists the token/user to chrome.storage.local; we mirror
   * them into React state so ProtectedRoute swaps in the app and useSessions
   * hydrates from the backend once isAuthenticated flips true.
   */
  const login = async ({ email, password }) => {
    try {
      setError(null);
      const response = await apiLogin({ email, password });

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
   * Register a new account with email and password, then sign in.
   *
   * The /register response returns a slim user object ({ _id, name, email }),
   * so we refresh from /auth/me afterward to hydrate the full profile.
   */
  const register = async ({ name, email, password, confirmPassword }) => {
    try {
      setError(null);
      const response = await apiRegister({ name, email, password, confirmPassword });

      if (response.success && response.data) {
        setTokenState(response.data.token);
        setUserState(response.data.user);
        setIsAuthenticated(true);

        // Best-effort: pull the full user profile now that we're authenticated.
        // Failure here must not block a successful signup.
        refreshUser().catch((err) => {
          console.error("[Auth] Failed to refresh user after register:", err);
        });

        return response.data;
      }

      throw new Error(response.message || "Registration failed");
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  /**
   * Step 1 of OTP signup: request an email verification code.
   * No account is created yet; the user must verify the code next.
   */
  const requestSignupOtp = async ({ name, email, password, confirmPassword, referralCode }) => {
    try {
      setError(null);
      const response = await apiRequestSignupOtp({
        name,
        email,
        password,
        confirmPassword,
        referralCode,
      });

      if (response.success) {
        return response.data;
      }

      throw new Error(response.message || "Could not send verification code");
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  /**
   * Step 2 of OTP signup: verify the code, create the account, and sign in.
   * The verify response returns a slim user object, so we refresh from
   * /auth/me afterward to hydrate the full profile.
   */
  const verifySignupOtp = async ({ email, code }) => {
    try {
      setError(null);
      const response = await apiVerifySignupOtp({ email, code });

      if (response.success && response.data) {
        setTokenState(response.data.token);
        setUserState(response.data.user);
        setIsAuthenticated(true);

        refreshUser().catch((err) => {
          console.error("[Auth] Failed to refresh user after signup:", err);
        });

        return response.data;
      }

      throw new Error(response.message || "Could not verify code");
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  /**
   * Request a password reset code for an email.
   * The backend always responds generically (no account-existence leak), so we
   * just surface the success/failure of the request itself.
   */
  const requestPasswordReset = async ({ email }) => {
    try {
      setError(null);
      return await apiRequestPasswordReset({ email });
    } catch (err) {
      setError(err.message);
      throw err;
    }
  };

  /**
   * Reset the password with the emailed code, then sign in.
   * The /reset-password response returns a slim user object, so we refresh
   * from /auth/me afterward to hydrate the full profile.
   */
  const resetPassword = async ({ email, code, password, confirmPassword }) => {
    try {
      setError(null);
      const response = await apiResetPassword({ email, code, password, confirmPassword });

      if (response.success && response.data) {
        setTokenState(response.data.token);
        setUserState(response.data.user);
        setIsAuthenticated(true);

        refreshUser().catch((err) => {
          console.error("[Auth] Failed to refresh user after reset:", err);
        });

        return response.data;
      }

      throw new Error(response.message || "Could not reset password");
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
    login,
    register,
    requestSignupOtp,
    verifySignupOtp,
    requestPasswordReset,
    resetPassword,
    handleLogout,
    refreshUser,
  };

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

/**
 * useAuth hook - Use this in any component to access auth state and actions
 * @example
 * const { user, isAuthenticated, login, register } = useAuth();
 */
export function useAuth() {
  const context = useContext(AuthContext);

  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }

  return context;
}
