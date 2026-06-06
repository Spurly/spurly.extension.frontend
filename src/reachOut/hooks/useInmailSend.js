import { useState, useEffect, useCallback } from 'react';
import { MESSAGE_TYPES } from 'shared/constants/messages.js';
import { useCredits } from 'shared/features/credits/hooks/useCredits';
import { hasEnoughCredits } from 'shared/features/credits/gateways/credits-api.js';

const CREDITS_PER_INMAIL = 1;

export function useInmailSend() {
  const [isSending, setIsSending] = useState(false);
  const [progress, setProgress] = useState({ current: 0, total: 0, results: [] });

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
          optimisticDeduct(sentCount * CREDITS_PER_INMAIL);
          setTimeout(() => refreshBalance(), 2000);
        }
      }
    }
    chrome.runtime.onMessage.addListener(onMessage);
    return () => chrome.runtime.onMessage.removeListener(onMessage);
  }, [optimisticDeduct, refreshBalance]);

  const startSending = useCallback((recipients, { subject, body }, onToast) => {
    if (!recipients.length || !body.trim()) return;

    const needed = recipients.length * CREDITS_PER_INMAIL;
    if (balance !== null && !hasEnoughCredits(balance, needed)) {
      onToast?.({ tone: 'warn', text: `Need ${needed} credit${needed !== 1 ? 's' : ''} to send — current balance: ${balance.toFixed(1)}` });
      return;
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
