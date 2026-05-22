/**
 * Protected Route Component
 * Checks if user is authenticated before rendering protected content
 * Shows login screen if not authenticated
 */

import React from 'react';
import { useAuth } from '../../context/AuthContext.jsx';
import LoginScreen from './LoginScreen.jsx';

export function ProtectedRoute({ children }) {
  const { isAuthenticated, isLoading, error } = useAuth();

  console.log('[ProtectedRoute]', { isAuthenticated, isLoading, error });

  if (isLoading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', height: '100vh', flexDirection: 'column', gap: '1rem' }}>
        <p>Loading authentication...</p>
        {error && <p style={{ color: 'red', fontSize: '12px' }}>{error}</p>}
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginScreen />;
  }

  return children;
}

export default ProtectedRoute;
