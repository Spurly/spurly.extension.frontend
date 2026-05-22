/**
 * Side Panel Entry Point
 * Opens the extension UI as a persistent sidebar instead of a popup
 */

import React from "react";
import ReactDOM from "react-dom/client";
import Popup from "popup/components/Popup.jsx";
import { AuthProvider } from "context/AuthContext.jsx";
import { CreditsProvider } from "context/CreditsContext.jsx";
import ProtectedRoute from "popup/components/ProtectedRoute.jsx";
import "popup/styles/popup.css";
import "sidepanel/sidepanel.css";

const root = ReactDOM.createRoot(document.getElementById("root"));
root.render(
  <AuthProvider>
    <CreditsProvider>
      <ProtectedRoute>
        <Popup />
      </ProtectedRoute>
    </CreditsProvider>
  </AuthProvider>,
);
