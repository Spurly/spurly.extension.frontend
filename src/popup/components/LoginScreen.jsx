/**
 * Login Screen
 * Displayed when user is not authenticated
 * Provides LinkedIn OAuth login option
 */

import React, { useState } from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import { Spinner, LinkedIn, Error as ErrorIcon, Logo } from '../../common/components/Icon.jsx';
import './LoginScreen.css';

export default function LoginScreen() {
  const { startLinkedInLogin, loginWithToken, error, isLoading } = useAuth();
  const [isProcessing, setIsProcessing] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  const handleLinkedInClick = async () => {
    try {
      setIsProcessing(true);
      setErrorMessage(null);
      const authUrl = await startLinkedInLogin();

      if (!authUrl) {
        setErrorMessage('Could not get LinkedIn auth URL.');
        setIsProcessing(false);
        return;
      }

      // Open LinkedIn auth in a new popup window
      const width = 500;
      const height = 600;
      const left = window.screenX + (window.outerWidth - width) / 2;
      const top = window.screenY + (window.outerHeight - height) / 2;

      const popup = window.open(
        authUrl,
        'LinkedInAuth',
        `width=${width},height=${height},left=${left},top=${top}`
      );

      if (!popup) {
        setErrorMessage('Popup blocked. Please allow popups for this extension.');
        setIsProcessing(false);
        return;
      }

      // Listen for the success message from the backend's callback page.
      // The page is served by our backend at GET /api/auth/linkedin/callback
      // and posts: { type: 'linkedin-auth-success', token, user, state }.
      let settled = false;

      const handleMessage = async (event) => {
        if (event.source !== popup) return;
        if (event.data?.type !== 'linkedin-auth-success') return;

        const { token, user } = event.data;
        if (!token || !user) {
          setErrorMessage('Backend did not return a valid token.');
          setIsProcessing(false);
          return;
        }

        try {
          settled = true;
          await loginWithToken({ token, user });
          window.removeEventListener('message', handleMessage);
          if (!popup.closed) popup.close();
          // ProtectedRoute will swap us out for the real app once isAuthenticated flips
        } catch (err) {
          setErrorMessage(err.message || 'Failed to complete login.');
          setIsProcessing(false);
        }
      };

      window.addEventListener('message', handleMessage);

      // Cleanup if user closes the popup without completing
      const popupCheckInterval = setInterval(() => {
        if (popup.closed) {
          clearInterval(popupCheckInterval);
          clearTimeout(timeout);
          window.removeEventListener('message', handleMessage);
          if (!settled) setIsProcessing(false);
        }
      }, 500);

      // Hard timeout after 10 minutes
      const timeout = setTimeout(() => {
        clearInterval(popupCheckInterval);
        window.removeEventListener('message', handleMessage);
        if (popup && !popup.closed) popup.close();
        if (!settled) {
          setErrorMessage('Sign-in timed out. Please try again.');
          setIsProcessing(false);
        }
      }, 10 * 60 * 1000);
    } catch (err) {
      setErrorMessage(err.message || 'Failed to start login. Please try again.');
      setIsProcessing(false);
    }
  };

  if (isLoading) {
    return (
      <div className="login-screen">
        <div className="login-container">
          <div className="loading">
            <Spinner width="32" height="32" />
            <p>Loading...</p>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="login-screen">
      <div className="login-container">
        <div className="login-header">
          <Logo width="48" height="48" />
          <h1>LinkedIn Lead Capture</h1>
          <p>Sign in to start capturing leads</p>
        </div>

        <div className="login-content">
          {errorMessage && (
            <div className="error-message">
              <ErrorIcon width="20" height="20" />
              <span>{errorMessage}</span>
            </div>
          )}

          {error && (
            <div className="error-message">
              <ErrorIcon width="20" height="20" />
              <span>{error}</span>
            </div>
          )}

          <button
            className="btn-linkedin-login"
            onClick={handleLinkedInClick}
            disabled={isProcessing}
          >
            {isProcessing ? (
              <>
                <Spinner width="20" height="20" />
                <span>Signing in...</span>
              </>
            ) : (
              <>
                <LinkedIn width="20" height="20" />
                <span>Sign in with LinkedIn</span>
              </>
            )}
          </button>

          <div className="login-info">
            <p>
              <strong>What we'll do:</strong>
            </p>
            <ul>
              <li>Access your LinkedIn profile to authenticate</li>
              <li>Store your sessions and captured profiles securely</li>
              <li>Never post or modify your LinkedIn account</li>
            </ul>
          </div>
        </div>

        <div className="login-footer">
          <p>
            Your data is encrypted and stored securely on our servers.
          </p>
        </div>
      </div>
    </div>
  );
}
