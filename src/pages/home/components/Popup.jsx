/**
 * Popup — root shell. Composes useSessions + useProfileCapture + tabs.
 *
 * State ownership:
 *   - useSessions    → list of sessions, active session, create/rename/delete
 *   - useProfileCapture(activeSession) → profiles, selection, capture/save/visit
 *
 * The hook is the single source of truth for capture state, including which
 * profiles are selected. Tabs are pure views over `capture`.
 */
import React, { useState, useEffect } from "react";
import Header from "core/components/Header/Header.jsx";
import Footer from "core/components/Footer/Footer.jsx";
import Toast from "core/components/Toast/Toast.jsx";
import ReferralWidget from "shared/features/referrals/components/ReferralWidget.jsx";
import ExploreTab from "./tabs/ExploreTab.jsx";
import ReachOutTab from "./tabs/ReachOutTab.jsx";
import ConnectTab from "./tabs/ConnectTab.jsx";
import { useSessions } from "sessions/hooks/useSessions.js";
import { useProfileCapture } from "explore/hooks/useProfileCapture.js";
import { useToasts } from "core/hooks/useToasts.js";

export default function Popup() {
  const [tab, setTab] = useState("explore");
  const [pageState, setPageState] = useState("off");

  const sessionsApi = useSessions();
  const {
    sessions,
    activeId,
    counts,
    activeSession,
    switchSession,
    createSession,
    renameSession,
    deleteSession,
    refresh: refreshSessions,
    refreshSessions: refreshSessionList,
  } = sessionsApi;

  const { toasts, push: onToast } = useToasts();
  const capture = useProfileCapture(activeSession, {
    onAutoSave: (result) => {
      if (!result || result.savedCount === 0) return;
      if (result.success)
        onToast({
          tone: "ok",
          text: `Auto-saved ${result.savedCount} profiles`,
        });
      else onToast({ tone: "warn", text: result.error || "Auto-save failed" });
    },
    // The hook calls this after a first-time backend sync so the popup's
    // sessions state picks up the new backendSessionId (Chrome doesn't
    // redeliver same-context runtime broadcasts). Use the *light* refresh
    // here — it reads chrome.storage only and fires no network requests.
    // The heavy `refresh` would fan out one `profiles?limit=1` per session
    // (stale-count refresh), which is wasteful on every save.
    onRefreshSessions: refreshSessionList,
  });

  // Detect which LinkedIn page (if any) the active tab is on.
  useEffect(() => {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const url = tabs?.[0]?.url || "";
      if (url.includes("/sales/")) {
        setPageState("sales-navigator");
      } else if (url.includes("linkedin.com")) {
        setPageState("linkedin");
      } else {
        setPageState("off");
      }
    });
  }, [tab]);

  const onCreate = async (name) => {
    const s = await createSession(name);
    onToast({ tone: "ok", text: `Created "${s.name}"` });
    return s;
  };
  const onRename = async (id, name) => {
    await renameSession(id, name);
    onToast({ text: `Renamed to "${name}"` });
  };
  const onDelete = async (id) => {
    try {
      await deleteSession(id);
      onToast({ tone: "warn", text: "Session deleted" });
    } catch (e) {
      onToast({ tone: "warn", text: e.message || "Could not delete" });
    }
  };
  const onSwitch = async (id) => {
    if (id === activeId) return;
    await switchSession(id);
    const s = sessions.find((x) => x.id === id);
    onToast({ tone: "ok", text: `Switched to ${s?.name}` });
  };

  return (
    <div className="popup">
      <Header
        tab={tab}
        setTab={setTab}
        captureCount={capture.count}
        selectedCount={capture.selectedCount}
        sessions={sessions}
        currentId={activeId}
        counts={counts}
        onSwitch={onSwitch}
        onRename={onRename}
        onDelete={onDelete}
        onCreate={() => onCreate()}
      />

      <div className="body">
        {tab === "explore" && (
          <ExploreTab
            session={activeSession}
            capture={capture}
            onToast={onToast}
            pageState={pageState}
            onCreateSession={onCreate}
            onSwitchSession={onSwitch}
            onRefreshSessions={refreshSessionList}
          />
        )}
        {tab === "connect" && <ConnectTab capture={capture} onToast={onToast} />}
        {tab === "reach" && <ReachOutTab capture={capture} onToast={onToast} />}
      </div>

      <Footer
        session={activeSession}
        count={capture.count}
        isCapturing={capture.isCapturing}
        pageState={pageState}
      />

      <Toast toasts={toasts} />

      <ReferralWidget onToast={onToast} />
    </div>
  );
}
