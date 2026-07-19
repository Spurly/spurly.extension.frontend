/**
 * useProfileCapture(activeSession)
 * --------------------------------
 * Single source of truth for everything that happens to the profiles in the
 * currently-active capture session: live capture buffer, backend-saved list,
 * selection set, save / visit / clear actions, and status messages.
 *
 * Architecture:
 *   - chrome.storage.local holds the **live capture buffer** (transient).
 *   - The backend (`/profiles/session/{id}`) holds the **saved list** (canonical).
 *   - `profiles` exposed by this hook is the merged view (deduped by profileUrl,
 *     backend-saved row wins when both exist).
 *
 * Capture flow:
 *   start()  -> content script streams rows into the buffer
 *   stop()   -> capture stops, buffer keeps anything that was captured
 *   save()   -> sync session with backend if needed -> batchSaveProfiles ->
 *               clear buffer -> refetch backend list -> reset selection
 *
 * Caller (ExploreTab) decides when to prompt for a new session before calling
 * start(); the hook only exposes `isSessionUsed` so callers can branch.
 */

import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { MESSAGE_TYPES } from 'shared/constants/messages.js';
import { STORAGE_KEYS } from 'shared/constants/storageKeys.js';
import { exportProfilesAsCSV } from '../utils/csvExport.js';
import { getProfilesForSession } from 'sessions/gateways/session-store.gateway';
import {
  setSelectionForSession,
  getSelectionForSession,
} from 'sessions/gateways/session-store.gateway';
import {
  clearSessionProfiles,
  syncSessionWithBackend,
} from 'sessions/controllers/session.controller';
import { batchSaveProfiles, batchUpdateProfiles, getSessionProfiles } from '../gateways/profile-api.gateway';
import { useCredits } from 'shared/features/credits/hooks/useCredits';
import { calculateCreditsNeeded, hasEnoughCredits, getEffectiveActionCost, isActionBillingEnabled, fetchActionCosts } from 'shared/features/credits/gateways/credits-api.js';

/**
 * The detail scraper emits `firstName`/`lastName` and a nested
 * `experiences[0].{title,company}` rather than the flat `name`/`title`/`company`
 * the list-capture and the UI expect. It also defaults string fields to ''
 * when extraction fails, which would clobber valid existing values during a
 * naive spread-merge. Normalize before merging.
 */
function normalizeScrapedUpdate(scraped) {
  if (!scraped || typeof scraped !== 'object') return {};
  const out = {};
  for (const [k, v] of Object.entries(scraped)) {
    // Skip empty/absent values so a failed extraction never clobbers a good
    // existing value during the merge (e.g. a null connectionDegree from a
    // detail visit must not overwrite the degree captured during list capture).
    if (v === null || v === undefined) continue;
    if (typeof v === 'string' && v.trim() === '') continue;
    if (Array.isArray(v) && v.length === 0) continue;
    out[k] = v;
  }
  const fullName = `${scraped.firstName || ''} ${scraped.lastName || ''}`.trim();
  if (fullName) out.name = fullName;
  const firstExp = Array.isArray(scraped.experiences) ? scraped.experiences[0] : null;
  if (firstExp?.title) out.title = firstExp.title;
  if (firstExp?.company) out.company = firstExp.company;
  return out;
}

function mergeProfiles(saved = [], buffer = []) {
  // Backend rows are canonical; local buffer rows show only when not yet saved.
  const map = new Map();
  for (const p of saved) {
    if (p?.profileUrl) map.set(p.profileUrl, { ...p, _origin: 'saved', _captureStatus: p._captureStatus || 'none' });
  }
  for (const p of buffer) {
    if (!p?.profileUrl) continue;
    if (!map.has(p.profileUrl)) {
      map.set(p.profileUrl, { ...p, _origin: 'buffer', _captureStatus: p._captureStatus || 'none' });
    }
  }
  return Array.from(map.values());
}

export function useProfileCapture(activeSession, { onAutoSave, onRefreshSessions } = {}) {
  const sessionId = activeSession?.id || null;
  const backendSessionId = activeSession?.backendSessionId || null;

  // Raw underlying state — buffer (local) and saved (backend) lists are kept
  // separate; we expose a merged `profiles` view.
  const [buffer, setBuffer] = useState([]);
  const [saved, setSaved] = useState([]);
  const [savedTotal, setSavedTotal] = useState(0);
  const [savedVersion, setSavedVersion] = useState(0);
  const [selectedIds, setSelectedIdsState] = useState(new Set());

  const [isCapturing, setIsCapturing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isVisiting, setIsVisiting] = useState(false);
  const [visitProgress, setVisitProgress] = useState({ current: 0, total: 0 });
  const [status, setStatus] = useState('idle');

  // Credits system
  const { balance, refresh: refreshBalance, optimisticDeduct, revertOptimisticDeduct } = useCredits();
  const [creditModal, setCreditModal] = useState({ visible: false, mode: null, data: {} });

  // Live credit tracking during capture
  const [creditsUsed, setCreditsUsed] = useState(0);
  const creditsRemaining = balance !== null ? balance - creditsUsed : null;

  // Stable refs to avoid stale closures in message listeners and setTimeout callbacks.
  const saveRef = useRef(null);
  const onAutoSaveRef = useRef(onAutoSave);
  const onRefreshSessionsRef = useRef(onRefreshSessions);

  // Holds the in-flight save promise so concurrent save triggers (e.g. the
  // manual stop() timer and the CAPTURE_COMPLETE listener both firing on a
  // single Stop click) collapse into one batch POST instead of racing — the
  // second call would otherwise re-send the same buffer before it's cleared
  // and the backend rejects it with a duplicate-key error.
  const saveInFlightRef = useRef(null);

  // Used to ignore stale async results when the session changes mid-flight.
  const sessionRef = useRef(sessionId);
  useEffect(() => {
    sessionRef.current = sessionId;
  }, [sessionId]);

  // Keep refs current to avoid stale closures in message listeners.
  useEffect(() => {
    onAutoSaveRef.current = onAutoSave;
  }, [onAutoSave]);
  useEffect(() => {
    onRefreshSessionsRef.current = onRefreshSessions;
  }, [onRefreshSessions]);

  // Merged, deduped view exposed to consumers.
  const profiles = useMemo(() => mergeProfiles(saved, buffer), [saved, buffer]);
  // Total across all pages: backend total + any local-only buffer rows not yet saved.
  const count = useMemo(() => {
    const savedUrls = new Set(saved.map((p) => p.profileUrl));
    const bufferOnly = buffer.filter((p) => p?.profileUrl && !savedUrls.has(p.profileUrl)).length;
    return savedTotal + bufferOnly;
  }, [savedTotal, saved, buffer]);

  // Selection persistence. Always coerce to a fresh Set when writing.
  const setSelectedIds = useCallback(
    (next) => {
      const set = next instanceof Set ? new Set(next) : new Set(next || []);
      setSelectedIdsState(set);
      if (sessionRef.current) {
        setSelectionForSession(sessionRef.current, [...set]).catch(() => {});
      }
    },
    []
  );

  // ------- buffer + saved loaders -------

  const reloadBuffer = useCallback(async (sid) => {
    if (!sid) return [];
    const list = await getProfilesForSession(sid);
    if (sessionRef.current !== sid) return list;
    setBuffer(list);
    return list;
  }, []);

  const reloadSaved = useCallback(async (sid, beId, { limit = 50, skip = 0 } = {}) => {
    if (!sid || !beId) {
      // No backend session yet — nothing saved.
      if (sessionRef.current === sid) {
        setSaved([]);
        setSavedTotal(0);
      }
      return { profiles: [], pagination: { total: 0, limit, skip, pages: 0 } };
    }
    try {
      const res = await getSessionProfiles(beId, { limit, skip });
      const profiles = res?.data?.profiles || [];
      const pagination = res?.data?.pagination || { total: 0, limit, skip, pages: 0 };
      if (sessionRef.current !== sid) return { profiles, pagination };
      setSaved(Array.isArray(profiles) ? profiles : []);
      setSavedTotal(typeof pagination.total === 'number' ? pagination.total : profiles.length);
      return { profiles, pagination };
    } catch (e) {
      if (sessionRef.current === sid) {
        setSaved([]);
        setSavedTotal(0);
      }
      console.warn('[Capture] reloadSaved failed', e);
      return { profiles: [], pagination: { total: 0, limit, skip, pages: 0 } };
    }
  }, []);

  // Load everything for the active session whenever it changes.
  // Load only buffer + selection on session change. The saved list is owned by
  // the consumer (ExploreTab) which drives paginated fetches via refresh().
  useEffect(() => {
    if (!sessionId) {
      setBuffer([]);
      setSaved([]);
      setSavedTotal(0);
      setSelectedIdsState(new Set());
      return;
    }
    let cancelled = false;
    (async () => {
      const [bufList, selUrls] = await Promise.all([
        getProfilesForSession(sessionId),
        getSelectionForSession(sessionId),
      ]);
      if (cancelled || sessionRef.current !== sessionId) return;
      setBuffer(bufList);
      setSelectedIdsState(new Set(selUrls || []));
    })();
    return () => {
      cancelled = true;
    };
  }, [sessionId]);

  // Reset saved state when the backend session changes — the consumer's
  // paginated fetch will repopulate it.
  useEffect(() => {
    setSaved([]);
    setSavedTotal(0);
  }, [backendSessionId]);

  // Restore in-progress visit (independent of session).
  useEffect(() => {
    chrome.storage.local.get(['visitState'], (r) => {
      const vs = r.visitState;
      if (vs?.isVisiting) {
        setIsVisiting(true);
        setVisitProgress({ current: vs.current || 0, total: vs.total || 0 });
      }
    });
  }, []);

  // Prune selection whenever profiles change so the count never exceeds the
  // visible list. This is the bug fix for "shows 7 selected when 6 visible".
  useEffect(() => {
    setSelectedIdsState((prev) => {
      const valid = new Set(profiles.map((p) => p.profileUrl));
      let changed = false;
      const next = new Set();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      if (!changed) return prev;
      if (sessionRef.current) {
        setSelectionForSession(sessionRef.current, [...next]).catch(() => {});
      }
      return next;
    });
  }, [profiles]);

  // Track estimated credits that would be used (for display only)
  // NOTE: Actual credit deduction happens on backend AFTER save succeeds
  useEffect(() => {
    const estimatedCreditsNeeded = buffer.length * getEffectiveActionCost('PROFILE_CARD');
    setCreditsUsed(estimatedCreditsNeeded);

    // Auto-stop and auto-save capture if estimated credits would exceed balance.
    // Skip entirely when billing is disabled for card capture (it's free) so a
    // user with a low/zero balance is never auto-stopped on a free action.
    if (
      isActionBillingEnabled('PROFILE_CARD') &&
      isCapturing &&
      creditsRemaining !== null &&
      creditsRemaining <= 0 &&
      buffer.length > 0
    ) {
      setIsCapturing(false);
      setStatus('Capture stopped — insufficient credits. Saving captured profiles...');

      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        if (tabs[0]) {
          chrome.tabs.sendMessage(tabs[0].id, { action: MESSAGE_TYPES.STOP_CAPTURE });
        }
      });

      // Auto-save the captured profiles after a brief delay
      // Backend will attempt credit deduction during save
      setTimeout(async () => {
        const result = await saveRef.current?.();
        if (result?.success) {
          setStatus(`Auto-saved ${result.savedCount} profiles. Refreshing balance...`);
          refreshBalance(); // Refresh to get actual backend balance
          setTimeout(() => setStatus('idle'), 3000);
        }
      }, 500);
    }
  }, [buffer.length, isCapturing, creditsRemaining, refreshBalance]);

  // Listen for runtime updates from background / content script.
  useEffect(() => {
    const listener = (message) => {
      if (!sessionRef.current) return;

      if (message.action === MESSAGE_TYPES.UPDATE_COUNT) {
        const progress = message.progress || {};
        if (progress.status === 'scrolling') {
          setStatus(`Page ${progress.currentPage} — loading cards…`);
        } else if (progress.status === 'page_saved') {
          setStatus(`Page ${progress.currentPage} — ${progress.extractedCount} captured`);
        } else if (progress.status === 'navigating') {
          setStatus(
            `Page ${progress.currentPage} done — going to page ${progress.nextPage}…`
          );
        } else if (progress.currentPage > 1) {
          setStatus(`Page ${progress.currentPage} — ${progress.extractedCount} captured`);
        }
        // Always reload buffer on any UPDATE_COUNT message to ensure real-time updates
        reloadBuffer(sessionRef.current);
      } else if (message.action === MESSAGE_TYPES.VISIT_PROGRESS) {
        setVisitProgress({ current: message.current, total: message.total });
        setStatus(`Visited ${message.current} / ${message.total} profiles`);
        // Merge scraped profile data into the matching profile object
        if (message.profileData && message.profile?.profileUrl) {
          const profileUrl = message.profile.profileUrl;
          const { _debugInfo, ...rawData } = message.profileData;
          const cleanedData = normalizeScrapedUpdate(rawData);

          // Try to merge into buffer first, then saved
          let found = false;
          setBuffer((prev) => {
            const idx = prev.findIndex(p => p.profileUrl === profileUrl);
            if (idx >= 0) {
              const updated = [...prev];
              updated[idx] = { ...updated[idx], ...cleanedData, _captureStatus: 'captured' };
              found = true;
              return updated;
            }
            return prev;
          });

          if (!found) {
            setSaved((prev) => {
              const idx = prev.findIndex(p => p.profileUrl === profileUrl);
              if (idx >= 0) {
                const updated = [...prev];
                updated[idx] = { ...updated[idx], ...cleanedData, _captureStatus: 'captured' };
                return updated;
              }
              return prev;
            });
          }
        }
      } else if (message.action === MESSAGE_TYPES.VISIT_COMPLETE) {
        setIsVisiting(false);
        setVisitProgress({ current: 0, total: 0 });

        // Show completion status with credit information if available
        let statusMsg = `Done! Visited ${message.visited} of ${message.total}.`;
        if (message.creditsDeducted !== undefined) {
          statusMsg += ` ${message.creditsDeducted} credits deducted for details.`;
        }
        setStatus(statusMsg);

        // Refresh balance to show actual credit deduction
        refreshBalance();

        setTimeout(() => setStatus('idle'), 4000);
        // Auto-save captured details after a brief delay to let state updates settle
        setTimeout(async () => {
          const result = await saveRef.current?.();
          onAutoSaveRef.current?.(result);
        }, 200);
      } else if (message.action === MESSAGE_TYPES.CAPTURE_COMPLETE) {
        setIsCapturing(false);
        setStatus('Capture complete.');
        // Auto-save on natural completion (mirrors stop() behaviour)
        setTimeout(async () => {
          const sid = sessionRef.current;
          if (!sid) {
            setTimeout(() => setStatus('idle'), 2000);
            return;
          }
          const list = await reloadBuffer(sid);
          if (list.length > 0) {
            const result = await saveRef.current?.();
            onAutoSaveRef.current?.(result);
          } else {
            setTimeout(() => setStatus('idle'), 2000);
          }
        }, 500);
      }
    };

    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, [reloadBuffer]);

  // Listen directly to chrome.storage changes — more reliable than message
  // passing for keeping the buffer in sync. Fires whenever the content script
  // writes profiles to storage, regardless of message delivery.
  useEffect(() => {
    const onStorageChange = (changes, areaName) => {
      if (areaName !== 'local') return;
      if (!sessionRef.current) return;
      if (changes[STORAGE_KEYS.PROFILES_BY_SESSION]) {
        const newVal = changes[STORAGE_KEYS.PROFILES_BY_SESSION].newValue || {};
        const sessionProfiles = newVal[sessionRef.current] || [];
        setBuffer(sessionProfiles);
      }
    };
    chrome.storage.onChanged.addListener(onStorageChange);
    return () => chrome.storage.onChanged.removeListener(onStorageChange);
  }, []);

  // ------- actions -------

  /**
   * Start capture into the *active* session.
   *
   * We deliberately don't send a sessionId on the message — the content script
   * falls back to whatever `activeSessionId` is in storage at write time. This
   * makes the new-session flow safe: createSession() flips the active id, and
   * start() called right after captures into the new one even if the React
   * closure here still references the previous session.
   */
  const start = useCallback(() => {
    setIsCapturing(true);
    setStatus('Reloading page…');
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      const tab = tabs[0];
      if (!tab) {
        setStatus('Error: No active tab found');
        setIsCapturing(false);
        return;
      }
      const tabId = tab.id;

      const sendStart = () => {
        setStatus('Starting capture…');
        chrome.tabs.sendMessage(
          tabId,
          { action: MESSAGE_TYPES.START_CAPTURE },
          () => {
            if (chrome.runtime.lastError) {
              setStatus('Error: Content script not loaded. Refresh the page.');
              setIsCapturing(false);
            }
          }
        );
      };

      // Reload the LinkedIn / Sales Navigator tab first so capture always
      // starts from a fresh page (card list rebuilt from scratch, no stale
      // virtualized rows). The content script re-injects at document_end, so
      // we must wait for the tab to finish loading before sending START —
      // otherwise the message races the injection and is silently dropped.
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        chrome.tabs.onUpdated.removeListener(onUpdated);
        clearTimeout(fallback);
        // Small grace period so the freshly-injected content script has
        // registered its message listeners and LinkedIn's SPA has rendered
        // its initial card list.
        setTimeout(sendStart, 1200);
      };
      const onUpdated = (updatedTabId, changeInfo) => {
        if (updatedTabId === tabId && changeInfo.status === 'complete') finish();
      };
      // Safety net: if 'complete' never arrives, try anyway rather than hang.
      const fallback = setTimeout(finish, 20000);

      chrome.tabs.onUpdated.addListener(onUpdated);
      chrome.tabs.reload(tabId, {}, () => {
        if (chrome.runtime.lastError) {
          done = true;
          chrome.tabs.onUpdated.removeListener(onUpdated);
          clearTimeout(fallback);
          setStatus('Error: Could not reload the page');
          setIsCapturing(false);
        }
      });
    });
  }, []);

  const stop = useCallback(() => {
    setIsCapturing(false);
    setStatus('Stopping capture…');
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (tabs[0]) {
        chrome.tabs.sendMessage(tabs[0].id, { action: MESSAGE_TYPES.STOP_CAPTURE });
      }
    });
    // Give the content script a beat to flush its last batch.
    setTimeout(async () => {
      const sid = sessionRef.current;
      if (!sid) return;
      const list = await reloadBuffer(sid);
      if (list.length > 0) {
        const result = await saveRef.current?.();
        onAutoSaveRef.current?.(result);
      } else {
        setStatus('idle');
      }
    }, 500);
  }, [reloadBuffer]);

  /**
   * Save the current session's local buffer to the backend.
   * Resolves with `{ success, savedCount, totalCount, error? }` so the caller
   * can drive its own toast.
   */
  const save = useCallback(async () => {
    const sid = sessionRef.current;
    if (!sid) return { success: false, error: 'No active session' };

    // Check if there's anything to save: either new profiles in buffer OR profiles with captured details
    const capturedProfiles = profiles.filter((p) => p._captureStatus === 'captured');
    if (buffer.length === 0 && capturedProfiles.length === 0) {
      return { success: false, error: 'Nothing to save — buffer is empty' };
    }

    setIsSaving(true);
    setStatus('Saving…');

    try {
      // 1) Sync — make sure we have a backend session ID.
      let beId = backendSessionId;
      let didSync = false;
      if (!beId) {
        const sync = await syncSessionWithBackend(sid);
        if (!sync.success) {
          setStatus('idle');
          return { success: false, error: sync.error || 'Sync failed' };
        }
        beId = sync.backendSessionId;
        didSync = true;
      }

      let totalSaved = 0;

      // 2) Push new profiles from buffer (POST)
      if (buffer.length > 0) {
        const res = await batchSaveProfiles(beId, buffer);
        if (!res?.success) {
          setStatus('idle');
          return { success: false, error: res?.message || 'Save failed' };
        }
        const savedCount = res.data?.savedCount || 0;
        totalSaved += savedCount;
      }

      // 3) Update profiles with captured details (PUT)
      if (capturedProfiles.length > 0) {
        const res = await batchUpdateProfiles(beId, capturedProfiles);
        if (!res?.success) {
          setStatus('idle');
          return { success: false, error: res?.message || 'Update failed' };
        }
        const updatedCount = res.data?.updatedCount || 0;
        totalSaved += updatedCount;
      }

      // 4) Clear buffer + selection. The consumer (ExploreTab) re-fetches the
      //    canonical saved list with its current pagination params via the
      //    savedVersion bump below.
      if (buffer.length > 0) {
        await clearSessionProfiles(sid);
        if (sessionRef.current === sid) {
          setBuffer([]);
          setSelectedIds(new Set());
        }
      }

      // 5) If we just created the backend session, the new backendSessionId is
      //    only in chrome.storage — same-context broadcasts aren't redelivered
      //    by Chrome, so useSessions in this popup hasn't picked it up. Refresh
      //    explicitly so activeSession.backendSessionId propagates into React
      //    state before the savedVersion bump triggers the saved-list refetch.
      //    Without this, `refresh` keeps a stale `null` beId and the GET is
      //    skipped — the saved list stays empty until the user changes session.
      if (didSync) {
        try {
          await onRefreshSessionsRef.current?.();
        } catch (_) {}
      }
      setSavedVersion((v) => v + 1);

      setStatus(`Saved ${totalSaved} profiles.`);
      setTimeout(() => setStatus('idle'), 3000);
      return { success: true, savedCount: totalSaved, totalCount: totalSaved };
    } catch (error) {
      setStatus('idle');
      return { success: false, error: error?.message || 'Save failed' };
    } finally {
      setIsSaving(false);
    }
  }, [buffer, profiles, backendSessionId, setSelectedIds]);

  /**
   * Check credits and show modal before saving
   * If user confirms in the modal, executes the actual save
   */
  const saveWithCreditsCheck = useCallback(() => {
    // Collapse concurrent save triggers into the single in-flight request so
    // the same buffer isn't POSTed twice (duplicate-key error on the backend).
    // The lock (saveInFlightRef.current = run) MUST be set synchronously,
    // before any `await`. Previously the credits/billing checks below ran
    // before the lock was set, so two near-simultaneous triggers (e.g. the
    // stop() timeout and the CAPTURE_COMPLETE listener firing off one Stop
    // click) could both pass the empty-lock check, both await
    // fetchActionCosts(), and both call save() with the identical buffer —
    // producing two concurrent batch POSTs and a duplicate-key error on the
    // backend's ordered bulkWrite.
    if (saveInFlightRef.current) return saveInFlightRef.current;

    const sid = sessionRef.current;
    if (!sid) return Promise.resolve({ success: false, error: 'No active session' });

    // Check if there's anything to save
    const capturedProfiles = profiles.filter((p) => p._captureStatus === 'captured');
    if (buffer.length === 0 && capturedProfiles.length === 0) {
      return Promise.resolve({ success: false, error: 'Nothing to save — buffer is empty' });
    }

    const run = (async () => {
      try {
        // Just-in-time refresh so an admin billing toggle is honored immediately.
        await fetchActionCosts();

        // Calculate credits needed (0 when billing for card capture is disabled).
        const creditsNeeded = calculateCreditsNeeded(buffer.length, 'PROFILE_CARD');

        // Check if user has enough credits
        if (balance === null) {
          // Credits still loading, wait a moment
          return { success: false, error: 'Checking credits...' };
        }

        if (!hasEnoughCredits(balance, creditsNeeded)) {
          // Show insufficient credits modal
          setCreditModal({
            visible: true,
            mode: 'insufficient',
            data: {
              profileCount: buffer.length,
              creditsNeeded,
              currentBalance: balance,
            },
          });
          return { success: false, error: 'Insufficient credits' };
        }

        // Save directly — backend handles credit deduction atomically.
        const result = await save();
        if (result.success) {
          setTimeout(() => refreshBalance(), 1000);
        }
        return result;
      } finally {
        saveInFlightRef.current = null;
      }
    })();
    saveInFlightRef.current = run;
    return run;
  }, [buffer, profiles, balance, save, optimisticDeduct, revertOptimisticDeduct, refreshBalance]);

  // Keep saveRef current to enable auto-save from message listeners without stale closures.
  useEffect(() => {
    saveRef.current = saveWithCreditsCheck;
  }, [saveWithCreditsCheck]);

  const download = useCallback(
    (filenamePrefix) => {
      if (profiles.length === 0) return;
      try {
        const date = new Date().toISOString().split('T')[0];
        const safe = (filenamePrefix || 'session')
          .replace(/[^a-z0-9-_]/gi, '-')
          .toLowerCase();
        exportProfilesAsCSV(profiles, `${safe}-${date}.csv`);
      } catch (e) {
        setStatus('Error downloading file');
        console.error('[Capture] download error', e);
      }
    },
    [profiles]
  );

  const startVisiting = useCallback(
    async (subset) => {
      const targets = subset && subset.length ? subset : profiles;
      if (targets.length === 0) return;

      // Just-in-time refresh so an admin billing toggle is honored immediately.
      await fetchActionCosts();

      // Calculate credits needed per profile detail capture (DB-backed cost).
      // Effective cost is 0 when billing is disabled for this action (free).
      const creditsNeeded = targets.length * getEffectiveActionCost('PROFILE_DETAILS');

      // Check if balance is loaded
      if (balance === null) {
        setStatus('Checking credits before visiting...');
        return;
      }

      // Check if user has enough credits
      if (balance < creditsNeeded) {
        setStatus(`Insufficient credits. Need ${creditsNeeded}, have ${balance}.`);
        setCreditModal({
          visible: true,
          mode: 'insufficient',
          data: {
            profileCount: targets.length,
            creditsNeeded,
            currentBalance: balance,
          },
        });
        return;
      }

      // Mark all targets as 'capturing' and start immediately
      const targetUrls = new Set(targets.map(p => p.profileUrl));
      setBuffer((prev) =>
        prev.map(p =>
          targetUrls.has(p.profileUrl)
            ? { ...p, _captureStatus: 'capturing' }
            : p
        )
      );
      setSaved((prev) =>
        prev.map(p =>
          targetUrls.has(p.profileUrl)
            ? { ...p, _captureStatus: 'capturing' }
            : p
        )
      );

      setIsVisiting(true);
      setVisitProgress({ current: 0, total: targets.length });
      setStatus(`Visiting ${targets.length} profiles to capture details...`);

      chrome.runtime.sendMessage({
        action: MESSAGE_TYPES.VISIT_PROFILES,
        profiles: targets,
        sessionId,
      });
    },
    [profiles, balance, sessionId]
  );

  const stopVisiting = useCallback(() => {
    setIsVisiting(false);
    chrome.runtime.sendMessage({ action: MESSAGE_TYPES.STOP_VISITING });
  }, []);


  /** Refetch the canonical saved list from the backend for the active session.
   *
   * Reads `sessionId` from the closure (not `sessionRef.current`) because the
   * ref is updated in an effect on the parent (Popup) and React runs child
   * effects (ExploreTab's fetch) before parent effects. On a session switch,
   * the ref would still hold the previous session ID when refresh fires, and
   * the bail-out check in reloadSaved would drop the result. The closure
   * captures the latest sessionId on every re-render. */
  const refresh = useCallback(async (params = {}) => {
    if (!sessionId) return { profiles: [], pagination: { total: 0, pages: 0 } };
    return await reloadSaved(sessionId, backendSessionId, params);
  }, [sessionId, backendSessionId, reloadSaved]);

  /** Mark the saved list as stale so the consumer's paginated fetch effect
   * re-runs, picking up the latest `refresh` closure (which may now have a
   * fresh `backendSessionId`). Used by save paths that live outside this
   * hook (e.g. the enrich/CSV flow in ExploreTab) so they get the same
   * post-save refetch the in-hook `save()` triggers. */
  const bumpVersion = useCallback(() => {
    setSavedVersion((v) => v + 1);
  }, []);

  // ------- selection helpers -------

  const toggle = useCallback(
    (profileOrId) => {
      const id =
        typeof profileOrId === 'string' ? profileOrId : profileOrId?.profileUrl;
      if (!id) return;
      setSelectedIdsState((prev) => {
        const next = new Set(prev);
        next.has(id) ? next.delete(id) : next.add(id);
        if (sessionRef.current) {
          setSelectionForSession(sessionRef.current, [...next]).catch(() => {});
        }
        return next;
      });
    },
    []
  );

  const setSelectionFromList = useCallback(
    (list, mode = 'replace') => {
      const ids = list.map((p) => (typeof p === 'string' ? p : p?.profileUrl)).filter(Boolean);
      setSelectedIdsState((prev) => {
        let next;
        if (mode === 'add') {
          next = new Set(prev);
          ids.forEach((id) => next.add(id));
        } else if (mode === 'remove') {
          next = new Set(prev);
          ids.forEach((id) => next.delete(id));
        } else {
          next = new Set(ids);
        }
        if (sessionRef.current) {
          setSelectionForSession(sessionRef.current, [...next]).catch(() => {});
        }
        return next;
      });
    },
    []
  );

  // True once the session has captured or saved any profiles.
  // Drives the "should we prompt for a new session?" decision in callers.
  const isSessionUsed = useMemo(
    () => buffer.length > 0 || saved.length > 0,
    [buffer.length, saved.length]
  );

  return {
    // data
    profiles,
    count,
    selectedIds,
    selectedCount: selectedIds.size,

    // flags
    isCapturing,
    isSaving,
    isVisiting,
    visitProgress,
    status,
    isSessionUsed,
    hasBuffer: buffer.length > 0,
    bufferCount: buffer.length,
    savedCount: saved.length,
    savedVersion,

    // capture / save / download / clear
    start,
    stop,
    save: saveWithCreditsCheck,  // Use the credits-aware save function
    download,
    refresh,
    bumpVersion,

    // credits
    creditModal,
    setCreditModal,
    creditsUsed,
    creditsRemaining,

    // selection
    setSelectedIds,
    toggle,
    setSelectionFromList,

    // visit
    startVisiting,
    stopVisiting,
  };
}
