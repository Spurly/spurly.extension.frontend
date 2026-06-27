import { useState, useEffect, useCallback, useRef } from 'react';
import { MESSAGE_TYPES } from 'shared/constants/messages.js';
import { useCredits } from 'shared/features/credits/hooks/useCredits';
import { hasEnoughCredits, getEffectiveActionCost, fetchActionCosts } from 'shared/features/credits/gateways/credits-api.js';
import { getDailyUsage } from 'shared/features/usage/gateways/usage-api.js';

export function useInmailSend() {
  const [isSending, setIsSending] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0, results: [] });
  // Held in a ref so the INMAIL_COMPLETE listener can fire a toast without the
  // listener depending on the latest onToast and being re-registered each send.
  const onToastRef = useRef(null);

  const { balance, optimisticDeduct, refresh: refreshBalance } = useCredits();

  useEffect(() => {
    function onMessage(message) {
      if (message.action === MESSAGE_TYPES.INMAIL_PROGRESS) {
        setProgress({
          current: message.current,
          total: message.total,
          results: message.results,
        });
      } else if (message.action === MESSAGE_TYPES.INMAIL_COMPLETE) {
        setIsSending(false);
        setProgress((p) => ({ ...p, results: message.results, current: p.total }));
        const sentCount = message.results.filter((r) => r.success).length;
        if (sentCount > 0) {
          // Cost is charged server-side per successful send; this mirror is
          // used for the optimistic UI update only. Effective cost is 0 when
          // billing is disabled for this action, so the balance isn't touched.
          optimisticDeduct(sentCount * getEffectiveActionCost('SEND_MESSAGE'));
          setTimeout(() => refreshBalance(), 2000);
        }

        // Daily plan limit was hit mid-session — inform the user.
        if (message.limitReached) {
          onToastRef.current?.({
            tone: 'warn',
            text: `Daily message limit reached. ${sentCount} sent today. Limit resets at midnight UTC.`,
          });
          return; // Skip the "needs connection" toast when limit was the stopper
        }

        // Profiles that failed because they aren't messageable (no Message
        // button on LinkedIn) — tell the user to connect with them first.
        const needConnect = message.results.filter((r) => r.needsConnection);
        if (needConnect.length > 0) {
          const names = needConnect.map((r) => r.name).filter(Boolean);
          const who = names.length
            ? names.slice(0, 3).join(', ') + (names.length > 3 ? ` +${names.length - 3} more` : '')
            : `${needConnect.length} profile${needConnect.length !== 1 ? 's' : ''}`;
          onToastRef.current?.({
            tone: 'warn',
            text: `Couldn't message ${who} — send a connection request first.`,
          });
        }
      }
    }
    chrome.runtime.onMessage.addListener(onMessage);
    return () => chrome.runtime.onMessage.removeListener(onMessage);
  }, [optimisticDeduct, refreshBalance]);

  const startSending = useCallback(async (recipients, { subject, body }, onToast) => {
    if (!recipients.length || !body.trim()) return;
    onToastRef.current = onToast;

    // Just-in-time refresh: pull the latest cost + billing flags right before
    // gating so an admin toggle is honored immediately (no polling). Failure
    // keeps the last-known values, so a network blip never blocks the action.
    await fetchActionCosts();

    // Pre-flight 1: credit balance check (effective cost is 0 when this action
    // is free, so the check passes and never blocks the user).
    const needed = recipients.length * getEffectiveActionCost('SEND_MESSAGE');
    if (balance !== null && !hasEnoughCredits(balance, needed)) {
      onToast?.({ tone: 'warn', text: `Need ${needed} credit${needed !== 1 ? 's' : ''} to send — current balance: ${balance.toFixed(1)}` });
      return;
    }

    // Pre-flight 2: daily plan limit check
    const usageResult = await getDailyUsage();
    if (usageResult.success) {
      const { remaining, limits } = usageResult.data;
      if (remaining.sendMessages <= 0) {
        onToast?.({
          tone: 'warn',
          text: `Daily message limit reached (${limits.sendMessagesPerDay}/day). Resets at midnight UTC.`,
        });
        return;
      }
      if (recipients.length > remaining.sendMessages) {
        onToast?.({
          tone: 'warn',
          text: `Only ${remaining.sendMessages} message${remaining.sendMessages !== 1 ? 's' : ''} remaining today. Reduce recipients or try again tomorrow.`,
        });
        return;
      }
    }

    setIsSending(true);
    setProgress({ current: 0, total: recipients.length, results: [] });

    chrome.runtime.sendMessage({
      action: MESSAGE_TYPES.START_INMAIL_SESSION,
      profiles: recipients,
      subject,
      body,
    });
  }, [balance]);

  const stopSending = useCallback(() => {
    chrome.runtime.sendMessage({ action: MESSAGE_TYPES.STOP_INMAIL_SESSION });
    setIsSending(false);
  }, []);

  return { isSending, progress, startSending, stopSending };
}
