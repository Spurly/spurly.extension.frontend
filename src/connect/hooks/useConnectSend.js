import { useState, useEffect, useCallback, useRef } from "react";
import { MESSAGE_TYPES } from "shared/constants/messages.js";
import { useCredits } from "shared/features/credits/hooks/useCredits";
import {
  hasEnoughCredits,
  getEffectiveActionCost,
  fetchActionCosts,
} from "shared/features/credits/gateways/credits-api.js";
import { getDailyUsage } from "shared/features/usage/gateways/usage-api.js";

export function useConnectSend() {
  const [isSending, setIsSending] = useState(false);
  const [progress, setProgress] = useState({
    current: 0,
    total: 0,
    results: [],
  });
  const onToastRef = useRef(null);

  const { balance, optimisticDeduct, refresh: refreshBalance } = useCredits();

  useEffect(() => {
    function onMessage(message) {
      if (message.action === MESSAGE_TYPES.CONNECT_PROGRESS) {
        setProgress({
          current: message.current,
          total: message.total,
          results: message.results,
        });
      } else if (message.action === MESSAGE_TYPES.CONNECT_COMPLETE) {
        setIsSending(false);
        setProgress((p) => ({
          ...p,
          results: message.results,
          current: p.total,
        }));
        const sentCount = message.results.filter((r) => r.success).length;
        if (sentCount > 0) {
          // Cost is charged server-side per successful send; this mirror is
          // used for the optimistic UI update only. Effective cost is 0 when
          // billing is disabled for this action, so the balance isn't touched.
          optimisticDeduct(
            sentCount * getEffectiveActionCost("SEND_CONNECTION"),
          );
          setTimeout(() => refreshBalance(), 2000);
        }

        // Daily plan limit was hit mid-session — inform the user.
        if (message.limitReached) {
          onToastRef.current?.({
            tone: "warn",
            text: `Daily connection limit reached. ${sentCount} sent today. Limit resets at midnight UTC.`,
          });
        }
      }
    }
    chrome.runtime.onMessage.addListener(onMessage);
    return () => chrome.runtime.onMessage.removeListener(onMessage);
  }, [optimisticDeduct, refreshBalance]);

  const startSending = useCallback(
    async (recipients, { note }, onToast) => {
      if (!recipients.length) return;
      onToastRef.current = onToast;

      // Just-in-time refresh: pull the latest cost + billing flags right before
      // gating so an admin toggle is honored immediately (no polling). Failure
      // keeps the last-known values, so a network blip never blocks the action.
      await fetchActionCosts();

      // Pre-flight 1: credit balance check (effective cost is 0 when this action
      // is free, so the check passes and never blocks the user).
      const needed =
        recipients.length * getEffectiveActionCost("SEND_CONNECTION");
      if (balance !== null && !hasEnoughCredits(balance, needed)) {
        onToast?.({
          tone: "warn",
          text: `Need ${needed} credit${needed !== 1 ? "s" : ""} to send — current balance: ${balance.toFixed(1)}`,
        });
        return;
      }

      // Pre-flight 2: daily plan limit check
      const usageResult = await getDailyUsage();
      if (usageResult.success) {
        const { remaining, limits } = usageResult.data;
        if (remaining.sendConnections <= 0) {
          onToast?.({
            tone: "warn",
            text: `Daily connection limit reached (${limits.sendConnectionsPerDay}/day). Resets at midnight UTC.`,
          });
          return;
        }
        if (recipients.length > remaining.sendConnections) {
          onToast?.({
            tone: "warn",
            text: `Only ${remaining.sendConnections} connection${remaining.sendConnections !== 1 ? "s" : ""} remaining today. Reduce recipients or try again tomorrow.`,
          });
          return;
        }
      }

      setIsSending(true);
      setProgress({ current: 0, total: recipients.length, results: [] });

      chrome.runtime.sendMessage({
        action: MESSAGE_TYPES.START_CONNECT_SESSION,
        profiles: recipients,
        note,
      });
    },
    [balance],
  );

  const stopSending = useCallback(() => {
    chrome.runtime.sendMessage({ action: MESSAGE_TYPES.STOP_CONNECT_SESSION });
    setIsSending(false);
  }, []);

  return { isSending, progress, startSending, stopSending };
}
