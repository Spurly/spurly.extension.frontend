import { useState, useEffect, useCallback, useRef } from 'react';
import { MESSAGE_TYPES } from 'shared/constants/messages.js';
import { useCredits } from 'shared/features/credits/hooks/useCredits';
import {
  hasEnoughCredits,
  getEffectiveActionCost,
  fetchActionCosts,
} from 'shared/features/credits/gateways/credits-api.js';
import { getDailyUsage } from 'shared/features/usage/gateways/usage-api.js';

const ACTION_COST_KEY = {
  connection: 'SEND_CONNECTION',
  message: 'SEND_MESSAGE',
};

const USAGE_KEY = {
  connection: 'sendConnections',
  message: 'sendMessages',
};

/**
 * Drives a send started from the Outreach tab.
 *
 * The actual work happens in the background worker, which creates a real
 * campaign and runs it — so results land in the outreach event log. This hook
 * only mirrors progress into the panel: which recipients are queued, which are
 * done, and how each one turned out.
 *
 * Progress arrives one result at a time (CAMPAIGN_PROGRESS carries `lastResult`),
 * so results accumulate here keyed by profileUrl.
 */
export function usePeopleCampaignSend() {
  const [isSending, setIsSending] = useState(false);
  const [recipients, setRecipients] = useState([]);
  const [actionType, setActionType] = useState(null);
  const [results, setResults] = useState({}); // profileUrl -> { success, error }
  const [current, setCurrent] = useState(0);
  const [finished, setFinished] = useState(false);
  // How many the background worker actually enrolled, when it differs from
  // the number we handed it. null until the first progress/complete message.
  const [backendTotal, setBackendTotal] = useState(null);

  const { balance, optimisticDeduct, refresh: refreshBalance } = useCredits();
  const onToastRef = useRef(null);
  const actionTypeRef = useRef(null);

  useEffect(() => {
    actionTypeRef.current = actionType;
  }, [actionType]);

  useEffect(() => {
    function onMessage(message) {
      if (!message?.action) return;

      if (message.action === MESSAGE_TYPES.CAMPAIGN_PROGRESS) {
        const entry = message.lastResult;
        setCurrent(message.current || 0);
        // Trust the worker's count over recipients.length: the backend can
        // enroll fewer members than we asked for (weekly invite budget, a
        // person that no longer resolves), and showing "3 / 10" while only 3
        // were ever queued makes a finished run look stalled.
        if (typeof message.total === 'number' && message.total > 0) {
          setBackendTotal(message.total);
        }
        if (entry?.profileUrl) {
          setResults((prev) => ({
            ...prev,
            [entry.profileUrl]: {
              success: !!entry.success,
              error: entry.success
                ? null
                : entry.needsConnection
                  ? 'Not a connection — send a connection request first'
                  : entry.error || 'Send failed',
            },
          }));
        }
      } else if (message.action === MESSAGE_TYPES.CAMPAIGN_COMPLETE) {
        setIsSending(false);
        setFinished(true);
        if (typeof message.total === 'number' && message.total > 0) {
          setBackendTotal(message.total);
        }
        // Cost is charged server-side per successful send; this mirrors it for
        // the balance display only.
        setResults((prev) => {
          const sent = Object.values(prev).filter((r) => r.success).length;
          if (sent > 0) {
            const key = ACTION_COST_KEY[actionTypeRef.current] || 'SEND_CONNECTION';
            optimisticDeduct(sent * getEffectiveActionCost(key));
            setTimeout(() => refreshBalance(), 2000);
          }
          return prev;
        });
      }
    }

    chrome.runtime.onMessage.addListener(onMessage);
    return () => chrome.runtime.onMessage.removeListener(onMessage);
  }, [optimisticDeduct, refreshBalance]);

  // If the panel was closed mid-run and reopened, the background is still
  // working — reflect that instead of showing an idle table.
  useEffect(() => {
    let cancelled = false;
    chrome.runtime
      .sendMessage({ action: MESSAGE_TYPES.GET_CAMPAIGN_STATE })
      .then((state) => {
        if (cancelled || !state?.running) return;
        setIsSending(true);
      })
      .catch(() => {
        /* worker asleep — nothing running */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  /**
   * Credits + daily-limit check for a send, with NO side effects — doesn't
   * touch `isSending`/recipients/etc, doesn't message the background worker.
   * Exists so a caller can ask "could this send even go through?" BEFORE
   * doing anything irreversible (like pushing profiles to Spurly), instead
   * of only finding out after. `startSending` below reuses it as its own
   * first gate, so the check is never skipped even for a caller that calls
   * `startSending` directly.
   *
   * @param {{count: number, actionType: 'connection'|'message'}} params
   * @returns {Promise<{ok: true} | {ok: false, error: string}>}
   */
  const checkSendEligibility = useCallback(
    async ({ count, actionType: action }) => {
      // Pull the latest cost/billing flags so an admin toggle is honored
      // immediately rather than on the next reload.
      await fetchActionCosts();

      const costKey = ACTION_COST_KEY[action] || 'SEND_CONNECTION';
      const needed = count * getEffectiveActionCost(costKey);
      if (balance !== null && !hasEnoughCredits(balance, needed)) {
        return {
          ok: false,
          error: `Need ${needed} credit${needed !== 1 ? 's' : ''} to send — balance: ${balance.toFixed(1)}`,
        };
      }

      // Daily plan limit.
      try {
        const usage = await getDailyUsage();
        if (usage?.success) {
          const key = USAGE_KEY[action];
          const remaining = usage.data?.remaining?.[key];
          if (typeof remaining === 'number') {
            if (remaining <= 0) {
              return { ok: false, error: 'Daily send limit reached. Resets at midnight UTC.' };
            }
            if (count > remaining) {
              return {
                ok: false,
                error: `Only ${remaining} send${remaining !== 1 ? 's' : ''} left today — reduce your selection.`,
              };
            }
          }
        }
      } catch (_) {
        // Usage check failed — the backend still enforces per action.
      }

      return { ok: true };
    },
    [balance],
  );

  const startSending = useCallback(
    async ({ people, actionType: action, connectionNote, messageSubject, messageBody }, onToast) => {
      if (!people?.length || isSending) return { started: false };
      onToastRef.current = onToast;

      const eligibility = await checkSendEligibility({ count: people.length, actionType: action });
      if (!eligibility.ok) {
        onToast?.({ tone: 'warn', text: eligibility.error });
        return { started: false, error: eligibility.error };
      }

      setActionType(action);
      setRecipients(people);
      setResults({});
      setCurrent(0);
      setBackendTotal(null);
      setFinished(false);
      setIsSending(true);

      let response;
      try {
        response = await chrome.runtime.sendMessage({
          action: MESSAGE_TYPES.START_PEOPLE_CAMPAIGN,
          payload: {
            personIds: people.map((p) => p._id),
            actionType: action,
            connectionNote: connectionNote || '',
            messageSubject: messageSubject || '',
            messageBody: messageBody || '',
          },
        });
      } catch (err) {
        response = { started: false, error: err?.message || 'Extension worker unreachable' };
      }

      if (!response?.started) {
        setIsSending(false);
        setRecipients([]);
        onToast?.({ tone: 'warn', text: response?.error || 'Could not start sending' });
        return { started: false, error: response?.error };
      }

      return { started: true };
    },
    [checkSendEligibility, isSending],
  );

  const stopSending = useCallback(() => {
    chrome.runtime.sendMessage({ action: MESSAGE_TYPES.CAMPAIGN_STOP }).catch(() => {});
    setIsSending(false);
    setFinished(true);
  }, []);

  const reset = useCallback(() => {
    setRecipients([]);
    setResults({});
    setCurrent(0);
    setBackendTotal(null);
    setFinished(false);
    setActionType(null);
  }, []);

  const sentCount = Object.values(results).filter((r) => r.success).length;
  const failedCount = Object.values(results).filter((r) => !r.success).length;

  return {
    isSending,
    finished,
    recipients,
    actionType,
    results,
    current,
    total: backendTotal ?? recipients.length,
    // How many we asked for, when the worker enrolled fewer — lets the UI
    // explain the shortfall instead of silently showing a smaller number.
    requestedTotal: recipients.length,
    notEnrolledCount: backendTotal === null ? 0 : Math.max(0, recipients.length - backendTotal),
    sentCount,
    failedCount,
    checkSendEligibility,
    startSending,
    stopSending,
    reset,
  };
}
