/**
 * Side Panel Entry Point
 * Opens the extension UI as a persistent sidebar instead of a popup
 */

import React from "react";
import ReactDOM from "react-dom/client";
import Popup from "pages/home/components/Popup.jsx";
import { AuthProvider } from "shared/auth/hooks/useAuth.js";
import { SubscriptionProvider } from "shared/features/subscription/context/SubscriptionContext.jsx";
import { CreditsProvider } from "shared/features/credits/context/CreditsContext.jsx";
import ProtectedRoute from "core/components/ProtectedRoute/ProtectedRoute.jsx";
import "pages/home/styles/popup.css";
import "pages/home/styles/embed-theme.css";
import "sidepanel/sidepanel.css";

// SubscriptionProvider sits inside AuthProvider (it needs isAuthenticated to
// know whether to fetch) and outside ProtectedRoute (which reads it to decide
// between the app and the paywall).
const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <AuthProvider>
    <SubscriptionProvider>
      <CreditsProvider>
        <ProtectedRoute>
          <Popup />
        </ProtectedRoute>
      </CreditsProvider>
    </SubscriptionProvider>
  </AuthProvider>,
);
