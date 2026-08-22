/**
 * Header — Spurly logo on the left, actions (credits, user, close) on the
 * right. No tabs: the panel is capture-only now.
 */
import React, { useState } from "react";
import * as I from "../Icon/Icon.jsx";
import { useAuth } from "shared/auth/hooks/useAuth";
import { useCredits } from "shared/features/credits/hooks/useCredits";
import { WEB_DASHBOARD_PEOPLE_URL } from "shared/constants/api.js";

/**
 * Open the web dashboard in a new foreground tab.
 *
 * `chrome.tabs.create` is the right call here and defaults to active:true, so
 * the tab comes to the front. The window.open fallback exists because this
 * component also renders inside the LinkedIn overlay iframe — chrome APIs are
 * present there today, but a panel that silently does nothing when they aren't
 * is worse than one that opens a plain tab. Same shape as openWebSignup in
 * LoginScreen.
 */
function openDashboard() {
  try {
    if (typeof chrome !== "undefined" && chrome.tabs && chrome.tabs.create) {
      chrome.tabs.create({ url: WEB_DASHBOARD_PEOPLE_URL, active: true });
      return;
    }
  } catch (_) {
    // fall through to window.open
  }
  window.open(WEB_DASHBOARD_PEOPLE_URL, "_blank", "noopener");
}

export default function Header() {
  const { user, handleLogout } = useAuth();
  const { balance, isLoading: creditsLoading } = useCredits();
  const [showLogoutMenu, setShowLogoutMenu] = useState(false);

  return (
    <div className="hdr">
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <div className="session-icon">
          <I.Logo />
        </div>
        <span style={{ fontWeight: 700, fontSize: 15 }}>Spurly</span>
      </div>

      <div className="hdr-actions">
        {user && (
          <>
            {/* Sits left of the credits chip. Icon-only to keep the header
                usable at the overlay's narrow width, so the accessible name
                has to come from the label attributes rather than the content. */}
            <button
              className="dashboard-link-btn"
              onClick={openDashboard}
              title="Open your Spurly dashboard"
              aria-label="Open your Spurly dashboard in a new tab"
            >
              <I.External />
            </button>

            <div className="credit-balance">
              <I.Zap />
              <span className="credit-value">
                {creditsLoading
                  ? "..."
                  : balance !== null
                    ? balance.toFixed(1)
                    : "0"}
              </span>
            </div>

            <div className="user-menu">
              <button
                className="user-profile-btn"
                onClick={() => setShowLogoutMenu(!showLogoutMenu)}
                title={`${user.name} (${user.email})`}
              >
                <I.User />
                <span>{user.name?.split(" ")[0]}</span>
              </button>

              {showLogoutMenu && (
                <div className="logout-menu">
                  <div className="user-info">
                    <p className="user-name">{user.name}</p>
                    <p className="user-email">{user.email}</p>
                  </div>
                  <button
                    className="logout-btn"
                    onClick={() => {
                      handleLogout();
                      setShowLogoutMenu(false);
                    }}
                  >
                    <I.LogOut />
                    <span>Logout</span>
                  </button>
                </div>
              )}
            </div>
          </>
        )}

        {/* Close the in-page overlay (posts to the parent content-script frame,
            which slides the panel away). No-op when not embedded. */}
        <button
          className="panel-close-btn"
          title="Close"
          aria-label="Close Spurly"
          onClick={() => {
            try {
              window.parent?.postMessage({ type: "SPURLY_CLOSE_PANEL" }, "*");
            } catch (_) {
              /* not embedded */
            }
          }}
        >
          <I.X />
        </button>
      </div>
    </div>
  );
}
