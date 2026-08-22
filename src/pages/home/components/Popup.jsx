/**
 * Popup — root shell.
 *
 * Single surface: Capture. A profile appears here the moment it's checked on
 * LinkedIn, and stays only until the user acts on it — either "Push to
 * Spurly" (save without sending) or the Outreach button (Connect / Message),
 * which pushes just the selected rows and fires the send in one motion. There
 * is no separate Outreach/Templates tab reading back from the database — see
 * CaptureTab.jsx for why.
 *
 * ConnectTab.jsx / ReachOutTab.jsx / OutreachTab.jsx / TemplatesTab.jsx are
 * still in the repo but unmounted — OutreachTab's saved-People-list flow and
 * per-send eligibility logic were folded into CaptureTab's live capture flow.
 */
import React, { useState, useEffect } from "react";
import Header from "core/components/Header/Header.jsx";
import Toast from "core/components/Toast/Toast.jsx";
import CaptureTab from "./tabs/CaptureTab.jsx";
import { usePeopleCapture } from "people/hooks/usePeopleCapture.js";
import { useToasts } from "core/hooks/useToasts.js";
import { classifyLinkedInUrl } from "explore/gateways/scrapers/pageDetection.js";

export default function Popup() {
  const [pageState, setPageState] = useState("off");

  const { toasts, push: onToast } = useToasts();
  const capture = usePeopleCapture();

  // Detect which LinkedIn surface the active tab is on. Re-syncs on in-tab
  // (SPA) navigation and tab switches so the banner + toggle stay accurate.
  useEffect(() => {
    let cancelled = false;

    const syncPageState = () => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (cancelled) return;
        setPageState(classifyLinkedInUrl(tabs?.[0]?.url || ""));
      });
    };

    syncPageState();

    const onUpdated = (_tabId, changeInfo, updatedTab) => {
      if (updatedTab?.active && changeInfo.url) syncPageState();
    };
    const onActivated = () => syncPageState();

    chrome.tabs.onUpdated.addListener(onUpdated);
    chrome.tabs.onActivated.addListener(onActivated);

    return () => {
      cancelled = true;
      chrome.tabs.onUpdated.removeListener(onUpdated);
      chrome.tabs.onActivated.removeListener(onActivated);
    };
  }, []);

  return (
    <div className="popup popup--capture-only">
      <Header />

      <div className="body">
        <CaptureTab capture={capture} onToast={onToast} pageState={pageState} />
      </div>

      <Toast toasts={toasts} />
    </div>
  );
}
