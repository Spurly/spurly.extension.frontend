/**
 * usePeopleCapture — flat, session-free People list + the staged/push flow.
 *
 * Two halves, one hook:
 *   1) The PUSHED list: `profiles`/`selectedIds`/`toggle`/`count` — same
 *      shape the old session-based useProfileCapture exposed, so ConnectTab
 *      and ReachOutTab (which only ever read those four things) keep working
 *      completely unchanged. Backed by GET /api/people (paginated).
 *   2) The STAGED list: profiles checked via the on-page checkboxes (any
 *      open LinkedIn tab), synced live from chrome.storage. The Capture tab
 *      lets the user review/deselect before "Push to Spurly", which posts
 *      the selected subset to POST /api/people/batch, removes just those
 *      from the staged list (partial push is supported — unpushed rows stay
 *      staged and stay checked on the page), and refreshes the pushed list.
 *
 * `selectedIds` (the connect/message selection) is intentionally in-memory
 * only for this flat-list model — there's no session to key persistence off
 * of, and resetting it on panel reopen is an acceptable, simple tradeoff.
 */
import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { pushPeopleBatch, getPeople } from '../gateways/people-api.gateway';
import { pushConnectionsBatch } from '../gateways/connections-api.gateway';
import { splitStagedByDestination, chunkRows } from 'shared/utils/stagedRouting';
import {
  getLinkedInToggleEnabled,
  setLinkedInToggleEnabled as persistToggle,
  getStagedPeople,
  setStagedPeople,
} from '../gateways/staged-store.gateway';
import { STORAGE_KEYS } from 'shared/constants/storageKeys.js';
import { useCredits } from 'shared/features/credits/hooks/useCredits';
import {
  calculateCreditsNeeded,
  hasEnoughCredits,
  fetchActionCosts,
} from 'shared/features/credits/gateways/credits-api.js';

export function usePeopleCapture() {
  // ---------- pushed (backend) list ----------
  const [profiles, setProfiles] = useState([]);
  const [total, setTotal] = useState(0);
  const [selectedIds, setSelectedIdsState] = useState(new Set());
  const [savedVersion, setSavedVersion] = useState(0);
  const [isLoading, setIsLoading] = useState(false);

  // ---------- staged (on-page checkbox) list ----------
  const [staged, setStaged] = useState([]);
  const [stagedSelectedIds, setStagedSelectedIds] = useState(new Set());
  const [linkedInToggleEnabled, setLinkedInToggleEnabledState] = useState(false);
  const [isPushing, setIsPushing] = useState(false);
  const [pushError, setPushError] = useState(null);

  const { balance, refresh: refreshBalance } = useCredits();
  const [creditModal, setCreditModal] = useState({ visible: false, mode: null, data: {} });

  // ------- initial load + live storage sync -------
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [enabled, stagedList] = await Promise.all([
        getLinkedInToggleEnabled(),
        getStagedPeople(),
      ]);
      if (cancelled) return;
      setLinkedInToggleEnabledState(enabled);
      setStaged(stagedList);
      // New staged rows start selected-for-push by default.
      setStagedSelectedIds(new Set(stagedList.map((p) => p.profileUrl)));
    })();

    const onStorageChange = (changes, areaName) => {
      if (areaName !== 'local') return;
      if (changes[STORAGE_KEYS.STAGED_PEOPLE]) {
        const next = Array.isArray(changes[STORAGE_KEYS.STAGED_PEOPLE].newValue)
          ? changes[STORAGE_KEYS.STAGED_PEOPLE].newValue
          : [];
        setStaged(next);
        // Auto-select any newly-staged profile; drop selection for anything
        // that's no longer staged (e.g. removed elsewhere).
        const nextUrls = new Set(next.map((p) => p.profileUrl));
        setStagedSelectedIds((prev) => {
          const kept = new Set([...prev].filter((id) => nextUrls.has(id)));
          for (const url of nextUrls) {
            if (!prev.has(url)) kept.add(url);
          }
          return kept;
        });
      }
      if (changes[STORAGE_KEYS.LINKEDIN_TOGGLE_ENABLED]) {
        setLinkedInToggleEnabledState(!!changes[STORAGE_KEYS.LINKEDIN_TOGGLE_ENABLED].newValue);
      }
    };
    chrome.storage.onChanged.addListener(onStorageChange);

    return () => {
      cancelled = true;
      chrome.storage.onChanged.removeListener(onStorageChange);
    };
  }, []);

  const setLinkedInToggleEnabled = useCallback(async (enabled) => {
    setLinkedInToggleEnabledState(enabled); // optimistic
    await persistToggle(enabled);
  }, []);

  // ------- pushed list: fetch/refresh -------
  const refresh = useCallback(async (params = {}) => {
    setIsLoading(true);
    try {
      const res = await getPeople(params);
      const list = res?.data?.people || [];
      const pagination = res?.data?.pagination || { total: list.length };
      setProfiles(list);
      setTotal(typeof pagination.total === 'number' ? pagination.total : list.length);
      return { profiles: list, pagination };
    } catch (e) {
      console.error('[People] refresh failed:', e);
      setProfiles([]);
      setTotal(0);
      return { profiles: [], pagination: { total: 0, pages: 0 } };
    } finally {
      setIsLoading(false);
    }
  }, []);

  const bumpVersion = useCallback(() => setSavedVersion((v) => v + 1), []);

  // Prune connect/message selection whenever the pushed list changes so the
  // count never exceeds what's actually visible/available.
  useEffect(() => {
    setSelectedIdsState((prev) => {
      const valid = new Set(profiles.map((p) => p.profileUrl));
      let changed = false;
      const next = new Set();
      for (const id of prev) {
        if (valid.has(id)) next.add(id);
        else changed = true;
      }
      return changed ? next : prev;
    });
  }, [profiles]);

  const toggle = useCallback((profileOrId) => {
    const id = typeof profileOrId === 'string' ? profileOrId : profileOrId?.profileUrl;
    if (!id) return;
    setSelectedIdsState((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  const setSelectionFromList = useCallback((list, mode = 'replace') => {
    const ids = list.map((p) => (typeof p === 'string' ? p : p?.profileUrl)).filter(Boolean);
    setSelectedIdsState((prev) => {
      if (mode === 'add') {
        const next = new Set(prev);
        ids.forEach((id) => next.add(id));
        return next;
      }
      if (mode === 'remove') {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      }
      return new Set(ids);
    });
  }, []);

  // ------- staged list: selection helpers (what to push) -------
  const toggleStaged = useCallback((profileOrId) => {
    const id = typeof profileOrId === 'string' ? profileOrId : profileOrId?.profileUrl;
    if (!id) return;
    setStagedSelectedIds((prev) => {
      const next = new Set(prev);
      next.has(id) ? next.delete(id) : next.add(id);
      return next;
    });
  }, []);

  const setStagedSelectionFromList = useCallback((list, mode = 'replace') => {
    const ids = list.map((p) => (typeof p === 'string' ? p : p?.profileUrl)).filter(Boolean);
    setStagedSelectedIds((prev) => {
      if (mode === 'add') {
        const next = new Set(prev);
        ids.forEach((id) => next.add(id));
        return next;
      }
      if (mode === 'remove') {
        const next = new Set(prev);
        ids.forEach((id) => next.delete(id));
        return next;
      }
      return new Set(ids);
    });
  }, []);

  // ------- push -------
  const pushInFlightRef = useRef(null);
  // `staged` is read fresh inside pushSubset via this ref rather than a hook
  // dependency, so a subset push started from the Outreach action always
  // removes against the latest staged list even if it changed mid-flight.
  const stagedRef = useRef(staged);
  stagedRef.current = staged;

  /**
   * Drop specific profileUrls from the staged list (storage + local state +
   * the checkbox selection). Also unchecks those cards on every open LinkedIn
   * tab, via the storage listener. Split out of pushSubset so the Outreach
   * flow can push first and only clear the rows once the send is really
   * under way.
   */
  const removeStagedByUrls = useCallback(async (urls) => {
    const drop = new Set((urls || []).filter(Boolean));
    if (drop.size === 0) return;
    const remaining = stagedRef.current.filter((p) => !drop.has(p.profileUrl));
    await setStagedPeople(remaining);
    setStaged(remaining);
    setStagedSelectedIds((prev) => {
      const next = new Set(prev);
      drop.forEach((url) => next.delete(url));
      return next;
    });
  }, []);

  /**
   * Push an arbitrary subset of staged profiles (not necessarily all of
   * `staged`) — used by the Outreach button, which only pushes the rows the
   * user selected for that send. On success, only those specific profileUrls
   * are removed from the staged list; everything else stays put.
   *
   * Credits are billed server-side per NEWLY-inserted Person, so re-pushing
   * someone already saved (e.g. a second Outreach action on the same lead)
   * is free — this client-side check is just a conservative "can they afford
   * the worst case" gate before attempting the call.
   *
   * @returns {Promise<{success:boolean, error?:string, idByUrl?:Record<string,string>, data?:object}>}
   */
  const pushSubset = useCallback(async (subset, { removeStaged = true } = {}) => {
    const toPush = Array.isArray(subset) ? subset.filter(Boolean) : [];
    if (toPush.length === 0) {
      return { success: false, error: 'Nothing to push' };
    }
    // Same in-flight guard `push` has. Without it, a double-fired Outreach
    // action could run two identical batches concurrently — harmless in the DB
    // (upsert by profileUrl) but it double-spends the daily capture quota.
    if (pushInFlightRef.current) {
      return { success: false, error: 'A push is already in progress' };
    }

    setIsPushing(true);
    setPushError(null);

    const run = (async () => {
      try {
        // Rows scraped from the user's own connections page belong in the
        // Connections collection, not People. The two go to different
        // endpoints; see shared/utils/stagedRouting.
        const { people, connections } = splitStagedByDestination(toPush);

        await fetchActionCosts();
        // Only LEADS cost credits. Capturing your own network is free and
        // unmetered server-side, so including those rows here would pop an
        // "insufficient credits" modal and block a push that would have
        // succeeded — and a user importing 3,000 connections would never get
        // past it.
        const creditsNeeded = calculateCreditsNeeded(people.length, 'PROFILE_CARD');

        if (people.length > 0 && balance !== null && !hasEnoughCredits(balance, creditsNeeded)) {
          setCreditModal({
            visible: true,
            mode: 'insufficient',
            data: { profileCount: people.length, creditsNeeded, currentBalance: balance },
          });
          return { success: false, error: 'Insufficient credits' };
        }

        // Chunked because a full connections sweep is thousands of rows with
        // long headlines — one request would blow past the server's JSON body
        // limit and fail the entire push.
        const idByUrl = {};
        const pushedUrls = [];
        let saved = 0;
        let firstError = null;

        const runChunks = async (rows, send) => {
          for (const chunk of chunkRows(rows)) {
            // Stop issuing requests once something has failed — the usual
            // cause is the daily capture limit, and hammering it just burns
            // round trips to collect the same error.
            if (firstError) break;
            let res;
            try {
              res = await send(chunk);
            } catch (e) {
              firstError = e?.message || 'Push failed';
              break;
            }
            if (!res?.success) {
              firstError = res?.message || 'Push failed';
              break;
            }
            saved += res.data?.saved ?? chunk.length;
            // Keyed by TRIMMED url: the backend trims profileUrl before
            // storing and echoes back the stored value, so a staged row whose
            // url carries stray whitespace would never match its own record
            // and would silently drop out of the send. Callers look up with
            // the same normalization.
            (res.data?.people || []).forEach((p) => {
              if (p?.profileUrl) idByUrl[String(p.profileUrl).trim()] = p._id;
            });
            // Track per chunk, not per call: a later chunk failing must not
            // un-stage the rows that already saved.
            chunk.forEach((p) => p?.profileUrl && pushedUrls.push(p.profileUrl));
          }
        };

        await runChunks(people, pushPeopleBatch);
        await runChunks(connections, pushConnectionsBatch);

        // Remove only what actually saved — anything not in this batch (or in
        // a chunk that failed) stays staged and stays checked on the LinkedIn
        // page, so a retry picks up exactly the remainder.
        // `removeStaged: false` lets a caller defer this until a follow-up
        // step succeeds (the Outreach flow keeps rows staged until the send
        // actually starts, so a failure in between leaves the selection
        // retryable rather than making it look like the profiles vanished).
        if (removeStaged && pushedUrls.length > 0) {
          await removeStagedByUrls(pushedUrls);
        }

        bumpVersion();
        setTimeout(() => refreshBalance(), 1000);

        if (firstError) {
          setPushError(firstError);
          return { success: false, error: firstError, idByUrl, data: { saved } };
        }

        return { success: true, idByUrl, data: { saved } };
      } catch (e) {
        const errMsg = e?.message || 'Push failed';
        setPushError(errMsg);
        return { success: false, error: errMsg };
      } finally {
        setIsPushing(false);
        pushInFlightRef.current = null;
      }
    })();

    pushInFlightRef.current = run;
    return run;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balance, bumpVersion, refreshBalance, removeStagedByUrls]);

  const push = useCallback(async () => {
    // Push everything currently staged. Selection/deselection happens on the
    // LinkedIn page (the injected bar's Select all / Clear, or unchecking a
    // card) — this button just mirrors and pushes the whole staged list.
    // Concurrency is handled by pushSubset's own in-flight guard.
    const toPush = staged.slice();
    if (toPush.length === 0) {
      return { success: false, error: 'Nothing to push' };
    }

    const result = await pushSubset(toPush);
    return result.success
      ? { success: true, savedCount: result.data?.saved ?? toPush.length, data: result.data }
      : result;
  }, [staged, pushSubset]);

  const stagedSelectedCount = useMemo(() => stagedSelectedIds.size, [stagedSelectedIds]);

  return {
    // pushed (backend) list — same shape ConnectTab/ReachOutTab already consume
    profiles,
    count: total,
    selectedIds,
    selectedCount: selectedIds.size,
    toggle,
    setSelectionFromList,
    isLoading,
    savedVersion,
    refresh,
    bumpVersion,

    // staged / push flow — CaptureTab only
    staged,
    stagedCount: staged.length,
    stagedSelectedIds,
    stagedSelectedCount,
    toggleStaged,
    setStagedSelectionFromList,
    linkedInToggleEnabled,
    setLinkedInToggleEnabled,
    isPushing,
    pushError,
    push,
    pushSubset,
    removeStagedByUrls,

    // credits
    creditModal,
    setCreditModal,
  };
}
