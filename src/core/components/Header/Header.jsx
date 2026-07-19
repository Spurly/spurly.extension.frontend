/**
 * Header — window dots, session selector, tab bar with sliding pill.
 */
import React, { useRef, useEffect, useState } from "react";
import * as I from "../Icon/Icon.jsx";
import SessionSelector from "../SessionSelector/SessionSelector.jsx";
import { useAuth } from "shared/auth/hooks/useAuth";
import { useCredits } from "shared/features/credits/hooks/useCredits";

const TABS = [
  { id: "explore", label: "Explore", icon: "Compass" },
  { id: "connect", label: "Connect", icon: "Plus" },
  { id: "reach", label: "Message", icon: "Send" },
];

export default function Header({
  tab,
  setTab,
  captureCount,
  selectedCount,
  sessions,
  currentId,
  counts,
  onSwitch,
  onRename,
  onDelete,
  onCreate,
}) {
  const ref = useRef(null);
  const [pill, setPill] = useState({ left: 0, width: 0 });
  const { user, handleLogout } = useAuth();
  const { balance, isLoading: creditsLoading } = useCredits();
  const [showLogoutMenu, setShowLogoutMenu] = useState(false);

  useEffect(() => {
    if (!ref.current) return;
    const idx = TABS.findIndex((t) => t.id === tab);
    const tabsEls = ref.current.querySelectorAll("[data-tab]");
    const el = tabsEls[idx];
    if (el) {
      const r = el.getBoundingClientRect();
      const pr = ref.current.getBoundingClientRect();
      setPill({ left: r.left - pr.left, width: r.width });
    }
  }, [tab, captureCount, selectedCount]);

  return (
    <div className="hdr">
      <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
        <SessionSelector
          sessions={sessions}
          currentId={currentId}
          counts={counts}
          onSwitch={onSwitch}
          onRename={onRename}
          onDelete={onDelete}
          onCreate={onCreate}
        />
      </div>

      <div className="tabs" ref={ref}>
        <div
          className="tab-pill"
          style={{ left: pill.left, width: pill.width }}
        />
        {TABS.map((t) => {
          const Icon = I[t.icon];
          const badge =
            t.id === "explore"
              ? captureCount
              : t.id === "reach"
                ? selectedCount
                : 0;
          return (
            <button
              key={t.id}
              data-tab={t.id}
              className="tab"
              data-active={tab === t.id}
              onClick={() => setTab(t.id)}
            >
              <Icon />
              <span>{t.label}</span>
              {badge > 0 && <span className="badge">{badge}</span>}
            </button>
          );
        })}
      </div>

      <div className="hdr-actions">
        {user && (
          <>
            {/* Credit Balance Display */}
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
      </div>
    </div>
  );
}
