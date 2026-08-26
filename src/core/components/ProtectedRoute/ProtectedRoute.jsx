/**
 * Protected Route Component
 * Two gates, in order: authentication, then subscription.
 *   not signed in      -> LoginScreen
 *   signed in, unpaid  -> SubscribeScreen
 *   signed in, paid    -> the app
 *
 * Auth is checked first because an unpaid-but-signed-out user needs to log
 * in before "unpaid" even means anything — and /subscriptions/me can't be
 * read without a token.
 */

import React from 'react';
import { useAuth } from 'shared/auth/hooks/useAuth';
import { useSubscription } from 'shared/features/subscription/context/SubscriptionContext.jsx';
import LoginScreen from 'pages/login/components/LoginScreen.jsx';
import SubscribeScreen from 'pages/subscribe/components/SubscribeScreen.jsx';

const centered = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  height: '100vh',
  flexDirection: 'column',
  gap: '1rem',
};

export function ProtectedRoute({ children }) {
  const { isAuthenticated, isLoading, error } = useAuth();
  const { isActive, isLoading: subLoading } = useSubscription();

  if (isLoading) {
    return (
      <div style={centered}>
        <p>Loading authentication...</p>
        {error && <p style={{ color: 'red', fontSize: '12px' }}>{error}</p>}
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginScreen />;
  }

  // Authenticated — now wait for the subscription check before deciding.
  // Rendering the app during this window would flash the full UI at an
  // unpaid user for a moment before yanking it away.
  if (subLoading) {
    return (
      <div style={centered}>
        <p>Checking your subscription...</p>
      </div>
    );
  }

  // Fails closed: anything other than a confirmed 'active' shows the paywall.
  if (!isActive) {
    return <SubscribeScreen />;
  }

  return children;
}

export default ProtectedRoute;
