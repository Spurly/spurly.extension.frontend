/**
 * ExploreTab — capture controls + profile list.
 *
 * Behavior contract:
 *   - Click Capture on an empty session → starts capturing into the current session.
 *   - Click Capture on a session that already has data (local buffer or already
 *     synced to backend) → opens a "Name new session" dialog. On confirm, a new
 *     session is created and capture starts on it. The current session keeps its
 *     data untouched.
 *   - Click Save → pushes the local buffer to the backend, clears the local
 *     buffer, refetches the canonical list from the backend, resets selection.
 *     The button re-enables for new captures (no sticky lock).
 */
import React, { useState, useMemo, useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import * as I from "core/components/Icon/Icon.jsx";
import { syncSessionWithBackend } from "sessions/controllers/session.controller";
import { API_BASE_URL } from "shared/constants/api.js";
import { getToken } from "shared/common/storage.js";
import DataTable from "core/components/DataTable/DataTable.jsx";
import CaptureDetailsButton from "core/components/DataTable/CaptureDetailsButton/CaptureDetailsButton.jsx";
import DownloadCsvButton from "core/components/DataTable/DownloadCsvButton/DownloadCsvButton.jsx";
import Pagination from "core/components/DataTable/Pagination/Pagination.jsx";
import Loader from "core/components/Loader/Loader.jsx";
import CreditModal from "shared/features/credits/components/CreditModal.jsx";

export default function ExploreTab({
  session,
  capture,
  onToast,
  pageState,
  onCreateSession,
  onSwitchSession,
  onRefreshSessions,
}) {
  const {
    profiles,
    count,
    selectedIds,
    isCapturing,
    isSaving,
    isVisiting,
    isSessionUsed,
    bufferCount,
    savedVersion,
    start,
    stop,
    save,
    download,
    refresh,
    bumpVersion,
    toggle,
    setSelectionFromList,
    startVisiting,
    stopVisiting,
    creditModal,
    setCreditModal,
    creditsUsed,
    creditsRemaining,
  } = capture;

  const [newSessionDialog, setNewSessionDialog] = useState(false);
  const [newSessionName, setNewSessionName] = useState("");
  const [salesNavWarning, setSalesNavWarning] = useState(false);
  const [detailCaptureMode, setDetailCaptureMode] = useState(false);
  const [isEnrichmentMode, setIsEnrichmentMode] = useState(false);
  const [enrichedProfiles, setEnrichedProfiles] = useState([]);
  // Persistent, dismissible import error. Shape: { title, detail, columns? }.
  // A toast is too ephemeral (2.8s) to read an actionable CSV error, so import
  // failures surface here and stay until the user dismisses or re-imports.
  const [importError, setImportError] = useState(null);
  const [pendingAction, setPendingAction] = useState(null); // 'capture' or 'enrich'
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [totalPages, setTotalPages] = useState(1);

  // Track the last fetch params to prevent duplicate concurrent requests.
  // `version` is included so a savedVersion bump (post-save refetch) is not
  // mistakenly deduped when page/pageSize haven't changed.
  const lastFetchParamsRef = useRef({ skip: -1, limit: -1, version: -1 });

  // Enrichment state is local to this component; reset it when the active
  // session changes so leftover CSV rows don't bleed into the next session.
  useEffect(() => {
    setEnrichedProfiles([]);
    setIsEnrichmentMode(false);
    setImportError(null);
    setCurrentPage(1); // Reset pagination when session changes
    // Reset fetch tracking to allow fresh fetch on new session
    lastFetchParamsRef.current = { skip: -1, limit: -1, version: -1 };
  }, [session?.id]);

  // When the active session acquires (or changes) its backend ID — e.g.
  // after the first save into a freshly-created session — invalidate the
  // fetch dedup. `await onRefreshSessions()` + `bumpVersion()` in save
  // paths are separated by a microtask boundary, so React may flush them
  // in two renders. The first render lands with the new `refresh` closure
  // but the old `savedVersion`; without this reset the dedup would falsely
  // match and skip the GET.
  useEffect(() => {
    lastFetchParamsRef.current = { skip: -1, limit: -1, version: -1 };
  }, [session?.backendSessionId]);

  // Validate currentPage when totalPages changes
  // If currentPage exceeds totalPages, reset to last valid page
  // IMPORTANT: Only depend on totalPages to avoid triggering extra fetches
  useEffect(() => {
    if (totalPages > 0 && currentPage > totalPages) {
      setCurrentPage(Math.max(1, totalPages));
    }
  }, [totalPages]); // Only re-run when totalPages changes, not currentPage

  // Fetch profiles with pagination when page or page size changes
  useEffect(() => {
    const fetchPaginatedProfiles = async () => {
      // Validate and clamp currentPage to [1, totalPages]
      const validPage = Math.max(1, Math.min(currentPage, totalPages || 1));
      const skip = (validPage - 1) * pageSize;

      // Prevent duplicate concurrent requests with identical parameters.
      // A savedVersion bump (post-save) must always re-fetch, even when
      // page/pageSize are unchanged — otherwise the table would stay empty
      // after a save until the user switches sessions.
      const lastParams = lastFetchParamsRef.current;
      if (
        lastParams.skip === skip &&
        lastParams.limit === pageSize &&
        lastParams.version === savedVersion
      ) {
        return;
      }

      // Update tracking ref before fetch
      lastFetchParamsRef.current = { skip, limit: pageSize, version: savedVersion };

      const result = await refresh({ limit: pageSize, skip });
      const p = result?.pagination;
      if (p) {
        const pages = p.pages ?? Math.max(1, Math.ceil((p.total || 0) / (p.limit || pageSize)));
        setTotalPages(pages);
      }
    };
    fetchPaginatedProfiles();
  }, [currentPage, pageSize, refresh, savedVersion]);

  // ---------- capture ----------

  const requestStart = async () => {
    if (pageState !== "sales-navigator" && pageState !== "linkedin") return;
    if (isSessionUsed) {
      // Auto-create a new session without prompting the user
      const fresh = await onCreateSession();
      if (fresh?.id) {
        setTimeout(() => {
          capture.start();
          onToast({ tone: "ok", text: `Capturing into "${fresh.name}"` });
        }, 50);
      }
      return;
    }
    start();
    onToast({ tone: "ok", text: "Capture started — scroll the page" });
  };

  const confirmNewSession = async () => {
    const name = newSessionName.trim();
    const fresh = await onCreateSession(name || undefined);
    setNewSessionDialog(false);
    setNewSessionName("");
    // useSessions sets activeSessionId, so the hook will reload itself.
    // We start the pending action once that's reflected — defer one tick.
    if (fresh?.id) {
      // No need to manually switch, createSession sets it active.
      setTimeout(() => {
        if (pendingAction === "capture") {
          capture.start();
          onToast({ tone: "ok", text: `Capturing into "${fresh.name}"` });
        } else if (pendingAction === "enrich") {
          onToast({
            tone: "ok",
            text: `Ready to enrich "${fresh.name}" — select CSV file`,
          });
          openEnrichFileDialog(fresh);
        }
        setPendingAction(null);
      }, 50);
    }
  };

  // ---------- detail capture ----------

  const selectedProfiles = useMemo(
    () =>
      [...enrichedProfiles, ...profiles].filter((p) =>
        selectedIds.has(p.profileUrl),
      ),
    [enrichedProfiles, profiles, selectedIds],
  );

  // A profile counts as Sales Navigator if it was captured from Sales Nav
  // (source) or its URL lives under linkedin.com/sales/.
  const isSalesNavProfile = (p) =>
    p?.source === "sales-navigator" ||
    (typeof p?.profileUrl === "string" && p.profileUrl.includes("/sales/"));

  // Runs the actual detail capture over the current selection.
  const runDetailCapture = () => {
    setDetailCaptureMode(true);
    startVisiting(selectedProfiles);
    onToast({
      tone: "ok",
      text: `Capturing details for ${selectedProfiles.length} profile${selectedProfiles.length === 1 ? "" : "s"}`,
    });
  };

  const handleStartDetailCapture = () => {
    if (selectedProfiles.length === 0) {
      onToast({
        tone: "warn",
        text: "Select at least one profile to capture details",
      });
      return;
    }
    // If nothing in the selection is a Sales Navigator profile, warn first —
    // the feature works best with Sales Nav — but let the user proceed.
    if (!selectedProfiles.some(isSalesNavProfile)) {
      setSalesNavWarning(true);
      return;
    }
    runDetailCapture();
  };

  const handleStopDetailCapture = () => {
    setDetailCaptureMode(false);
    stopVisiting();
    onToast({ tone: "warn", text: "Detail capture stopped" });
  };

  // ---------- enrich (CSV upload) ----------

  const saveEnrichedProfiles = async (profilesToSave, targetSession) => {
    if (profilesToSave.length === 0) return;
    // `targetSession` is pinned at click time by handleEnrichClick. We must
    // NOT fall back to the `session` prop — by the time the file picker
    // resolves, the user may have triggered an auto-created session and the
    // prop in this closure could be stale. Reading the wrong session here is
    // exactly the bug where profiles got saved into a previous session's
    // backend ID.
    const activeTarget = targetSession;

    try {
      let backendSessionId = activeTarget?.backendSessionId;
      let didSync = false;
      if (!backendSessionId && activeTarget?.id) {
        const sync = await syncSessionWithBackend(activeTarget.id);
        if (!sync?.success) {
          onToast({
            tone: "warn",
            text: sync?.error || "Could not create backend session",
          });
          return;
        }
        backendSessionId = sync.backendSessionId;
        didSync = true;
      }

      if (!backendSessionId) {
        onToast({ tone: "warn", text: "Session not ready — please try again" });
        return;
      }

      // Use the shared token accessor. The app persists the JWT under the
      // "authToken" key (STORAGE_KEYS.TOKEN); reading "accessToken" directly
      // always returned null, which is why import reported "Not authenticated"
      // even while logged in.
      const token = await getToken();

      if (!token) {
        onToast({ tone: "warn", text: "Not authenticated — please log in" });
        return;
      }

      const response = await fetch(
        `${API_BASE_URL}/sessions/${backendSessionId}/profiles/batch`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            mode: "enrich",
            profiles: profilesToSave,
          }),
        },
      );

      const apiRes = await response.json();

      if (response.ok && apiRes?.success) {
        onToast({
          tone: "ok",
          text: `✓ Saved ${profilesToSave.length} enriched profiles`,
        });
        setEnrichedProfiles([]);
        setIsEnrichmentMode(false);
        // Invalidate the fetch effect's dedup BEFORE any state updates.
        // When `didSync` is true, `await onRefreshSessions()` and the
        // subsequent `bumpVersion()` are separated by a microtask boundary,
        // so React may flush them in two renders. The first render lands
        // with a new `refresh` closure (new backendSessionId) but the old
        // savedVersion — the dedup check would see `{skip, limit, oldVer}`
        // matching `lastFetchParamsRef` and skip the GET. Resetting the
        // ref here guarantees the next effect run, in whichever render it
        // lands, will pass the dedup and fire the refetch.
        lastFetchParamsRef.current = { skip: -1, limit: -1, version: -1 };
        if (didSync && onRefreshSessions) {
          await onRefreshSessions();
        }
        bumpVersion?.();
      } else {
        onToast({
          tone: "warn",
          text: apiRes?.message || "Failed to save enriched profiles",
        });
      }
    } catch (apiError) {
      onToast({
        tone: "warn",
        text: "Error saving enriched profiles",
      });
      console.error("[Enrich] API call error:", apiError);
    }
  };

  // RFC 4180–style line splitter: respects double-quoted fields so embedded
  // commas (e.g. `"San Jose, California, United States"`) stay in one field
  // and `""` inside a quoted field decodes to a literal `"`. Newlines inside
  // quoted fields are not supported — the rest of parseCSV still splits the
  // text on `\n` first.
  const splitCsvLine = (line) => {
    const out = [];
    let cur = "";
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const c = line[i];
      if (inQuotes) {
        if (c === '"') {
          if (line[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          cur += c;
        }
      } else if (c === ",") {
        out.push(cur);
        cur = "";
      } else if (c === '"' && cur === "") {
        inQuotes = true;
      } else {
        cur += c;
      }
    }
    out.push(cur);
    return out.map((v) => v.trim());
  };

  const parseCSV = (text) => {
    // Strip a UTF-8 BOM if present so the first header isn't `﻿Name`.
    const clean = text.replace(/^﻿/, "");
    const lines = clean.split(/\r?\n/);
    if (lines.length === 0) return { headers: [], rows: [] };

    // Parse header row
    const headerLine = lines[0];
    const originalHeaders = splitCsvLine(headerLine);
    const headers = originalHeaders.map((h) => h.toLowerCase());

    // Parse data rows
    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line.trim()) continue;
      rows.push(splitCsvLine(line));
    }

    return { headers, rows, originalHeaders };
  };

  // Columns a CSV must contain (exact, lowercase) to be importable. Both the
  // LinkedIn URL and a display name are mandatory before we POST to the batch
  // endpoint.
  const REQUIRED_COLUMNS = ["profileurl", "name"];

  const handleEnrichClick = async () => {
    // Check if current session already has profiles
    if (isSessionUsed) {
      // Auto-create a new session without prompting the user. Pin the new
      // session as the target so the file-picker callbacks below — which
      // capture closures from THIS render — save into the newly-created
      // session, not the still-active old one.
      const fresh = await onCreateSession();
      if (fresh?.id) {
        setTimeout(() => openEnrichFileDialog(fresh), 50);
      }
      return;
    }

    // Session is empty, proceed with file upload using the current session
    // as the target. Capturing it now (rather than re-reading the `session`
    // prop inside saveEnrichedProfiles) keeps a later session switch from
    // redirecting the upload.
    openEnrichFileDialog(session);
  };

  const openEnrichFileDialog = (targetSession) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = ".csv";
    input.onchange = (e) => {
      const file = e.target.files?.[0];
      if (!file) return;

      // Clear any error from a previous attempt before parsing this file.
      setImportError(null);

      // Read file
      const reader = new FileReader();
      reader.onload = async (event) => {
        try {
          const csvText = event.target?.result;
          if (typeof csvText !== "string") {
            setImportError({
              title: "Couldn't read the file",
              detail:
                "Make sure you selected a valid .csv file and try again.",
            });
            return;
          }

          // Parse CSV
          const { headers, rows, originalHeaders } = parseCSV(csvText);

          // Gate 1: the file must actually have columns. An empty file, or one
          // whose contents aren't comma-separated, produces no usable headers.
          if (headers.length === 0 || (headers.length === 1 && !headers[0])) {
            setImportError({
              title: "This file appears to be empty",
              detail:
                "We couldn't read any columns. Export your list as a comma-separated .csv file and re-import.",
            });
            return;
          }

          // Gate 2: columns named exactly "profileurl" and "name" are both
          // required. Report whichever is missing and show the columns we DID
          // find so the user can rename the right ones.
          const missingColumns = REQUIRED_COLUMNS.filter(
            (col) => !headers.includes(col),
          );
          if (missingColumns.length > 0) {
            const missingList = missingColumns
              .map((c) => `"${c}"`)
              .join(" and ");
            setImportError({
              title:
                missingColumns.length === 1
                  ? `No ${missingList} column found`
                  : `Missing required columns: ${missingList}`,
              detail:
                'Your file must have both a "profileurl" and a "name" column (all lowercase, no spaces). Rename the matching columns and re-import.',
              columns: originalHeaders,
            });
            return;
          }

          // Gate 3: header row is fine, but there are no data rows to import.
          if (rows.length === 0) {
            setImportError({
              title: "No data rows found",
              detail:
                "This file only has a header row. Add at least one profile and re-import.",
            });
            return;
          }

          // Extract required column indices
          const profileUrlIndex = headers.findIndex((h) => h === "profileurl");
          const nameIndex = headers.findIndex((h) => h === "name");
          let skippedCount = 0;
          const profilesFromCSV = rows
            .map((row, idx) => {
              const profileUrl = row[profileUrlIndex]?.trim();
              const name = row[nameIndex]?.trim();
              // Both profileurl and name are mandatory — skip rows missing
              // either so we never send a blank-name profile to the backend.
              if (!profileUrl || !name) {
                skippedCount++;
                return null;
              }

              return {
                profileUrl,
                name,
                title: "",
                company: "",
                location: "",
                headline: "",
                email: "",
                phone: "",
                about: "",
                connectionCount: 0,
                education: [],
                experiences: [],
                skills: [],
                languages: [],
                website: "",
                _origin: "enrichment",
                _id: `enriched_${Date.now()}_${idx}`,
              };
            })
            .filter(Boolean);

          // Gate 4: the columns exist but no row had BOTH a profileurl and a
          // name filled in.
          if (profilesFromCSV.length === 0) {
            setImportError({
              title: "No valid rows to import",
              detail: `None of the ${rows.length} row${
                rows.length === 1 ? "" : "s"
              } had both a "profileurl" and a "name" filled in. Complete those two columns and re-import.`,
            });
            return;
          }

          // Store enriched profiles
          setEnrichedProfiles(profilesFromCSV);
          setIsEnrichmentMode(true);

          // Report partial success: tell the user how many rows were dropped
          // for a missing URL or name, instead of silently importing fewer.
          onToast({
            tone: "ok",
            text:
              skippedCount > 0
                ? `✓ Imported ${profilesFromCSV.length} profiles · skipped ${skippedCount} missing URL or name`
                : `✓ Imported ${profilesFromCSV.length} profiles from CSV`,
          });

          // Auto-save immediately. Forward the pinned `targetSession` so the
          // batch POST hits the session chosen at click time, not whatever
          // `session` happened to be when openEnrichFileDialog was defined.
          await saveEnrichedProfiles(profilesFromCSV, targetSession);
        } catch (error) {
          setImportError({
            title: "Couldn't parse the CSV",
            detail:
              "The file may be corrupted or not a valid CSV. Re-export it as a comma-separated .csv and try again.",
          });
          console.error("CSV parse error:", error);
        }
      };
      reader.readAsText(file);
    };
    input.click();
  };

  // ---------- list / search / selection ----------

  // Merge enriched profiles with regular profiles for display
  const displayProfiles = useMemo(() => {
    return [...enrichedProfiles, ...profiles];
  }, [enrichedProfiles, profiles]);

  // A session is "LinkedIn-only" when it has profiles and none came from Sales
  // Navigator (the only two sources are 'linkedin' | 'sales-navigator'). Regular
  // LinkedIn capture can't reliably get structured experience/skills, so we hide
  // the Current Company and Skills columns for these sessions.
  const isLinkedInOnlySession = useMemo(
    () =>
      displayProfiles.length > 0 &&
      displayProfiles.every((p) => p.source !== "sales-navigator"),
    [displayProfiles],
  );

  const columns = useMemo(
    () => [
      // Columns hidden for LinkedIn-only sessions: currentCompany, skills.
      {
        key: "name",
        header: "Name",
        minWidth: 150,
        render: (p) => {
          const hasMeta = p.connectionDegree != null || p.profileUrl;
          return (
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <span style={{ fontWeight: 500, lineHeight: 1.3 }}>
                {p.name}
              </span>
              {hasMeta && (
                <span
                  style={{ display: "flex", alignItems: "center", gap: 8 }}
                >
                  {p.connectionDegree != null && (
                    <ConnectionDegreeBadge degree={p.connectionDegree} />
                  )}
                  {p.profileUrl && (
                    <button
                      className="name-open-link"
                      title="Open profile"
                      onClick={(e) => {
                        e.stopPropagation();
                        chrome.tabs.create({ url: p.profileUrl });
                      }}
                    >
                      <I.External />
                    </button>
                  )}
                </span>
              )}
            </div>
          );
        },
      },
      {
        key: "title",
        header: "Title",
        minWidth: 120,
        render: (p) => placeholder(p.title),
      },
      {
        key: "company",
        header: "Company",
        minWidth: 120,
        render: (p) => placeholder(p.company),
      },
      {
        key: "location",
        header: "Location",
        minWidth: 100,
        render: (p) => placeholder(p.location),
      },
      {
        key: "headline",
        header: "Headline",
        minWidth: 150,
        cellStyle: { fontSize: 12 },
        render: (p) =>
          placeholder(
            p.headline
              ? p.headline.substring(0, 50) +
                  (p.headline.length > 50 ? "…" : "")
              : "",
          ),
      },
      {
        key: "email",
        header: "Email",
        minWidth: 120,
        cellStyle: { fontFamily: "var(--font-mono)", fontSize: 11 },
        render: (p) =>
          p.email
            ? p.email.substring(0, 30) + (p.email.length > 30 ? "…" : "")
            : lockedCell(),
      },
      {
        key: "phone",
        header: "Phone",
        minWidth: 120,
        cellStyle: { fontFamily: "var(--font-mono)", fontSize: 11 },
        render: (p) =>
          p.phone
            ? p.phone.substring(0, 20) + (p.phone.length > 20 ? "…" : "")
            : lockedCell(),
      },
      {
        key: "currentCompany",
        header: "Current Company",
        minWidth: 140,
        render: (p) => <CurrentCompanyCell experiences={p.experiences} />,
      },
      {
        key: "skills",
        header: "Skills",
        width: 60,
        align: "center",
        render: (p) => (
          <span
            style={{
              color: p.skills?.length ? "var(--ink-0)" : "var(--ink-3)",
            }}
          >
            {p.skills?.length || 0}
          </span>
        ),
      },
    ].filter(
      (col) =>
        !isLinkedInOnlySession ||
        (col.key !== "currentCompany" && col.key !== "skills"),
    ),
    [isLinkedInOnlySession],
  );

  const handleToggleAllVisible = (rows, allSelected) => {
    setSelectionFromList(rows, allSelected ? "remove" : "add");
  };

  // ---------- render ----------

  return (
    <div className="tab-panel" data-active={true}>
      <div className="explore-grid">
        <div className="capture-panel glass">
          <div className={`page-banner ${pageState === "off" ? "warn" : ""}`}>
            <span className="led" />
            <div style={{ flex: 1 }}>
              {pageState === "sales-navigator" ? (
                <span>
                  Connected to <code>Sales Navigator</code>
                </span>
              ) : pageState === "linkedin" ? (
                <span>
                  Connected to <code>LinkedIn</code>
                </span>
              ) : (
                <span>Not on LinkedIn — open a lead list to begin</span>
              )}
            </div>
          </div>

          <div>
            <div className="capture-status" data-active={isCapturing}>
              <span className="led" />
              <span>{isCapturing ? "Capturing live" : "Idle"}</span>
            </div>
            <div className="big-counter" style={{ marginTop: 10 }}>
              <span className="num">{count}</span>
              <span className="lbl">profiles</span>
            </div>
            <div className="session-line">
              <span>
                created{" "}
                <b>
                  {session?.createdAt
                    ? new Date(session.createdAt).toLocaleDateString()
                    : "—"}
                </b>
              </span>
              <span>·</span>
              <span>
                updated{" "}
                <b>
                  {session?.lastUpdated
                    ? new Date(session.lastUpdated).toLocaleTimeString([], {
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "—"}
                </b>
              </span>
            </div>

            {/* Credits display */}
            {isCapturing && creditsRemaining !== null && (
              <div style={{
                marginTop: 12,
                fontSize: 12,
                color: 'var(--ink-2)',
                display: 'flex',
                justifyContent: 'space-between',
                gap: 8,
              }}>
                <span>{creditsUsed} used</span>
                <span>·</span>
                <span style={{
                  color: creditsRemaining <= 0 ? 'var(--accent-danger)' : 'var(--ink-1)',
                }}>
                  {Math.max(0, creditsRemaining)} remaining
                </span>
              </div>
            )}
          </div>

          <div className="capture-actions">
            {!isCapturing ? (
              <div className="split-button-group">
                <button
                  className="btn btn-primary split-button-left"
                  onClick={requestStart}
                  disabled={pageState === "off"}
                  title={
                    pageState === "off"
                      ? "Open LinkedIn or Sales Navigator to begin"
                      : isSessionUsed
                        ? "Start a new session and begin capturing"
                        : "Start capturing into this session"
                  }
                >
                  <I.Play /> Capture
                </button>
                <button
                  className="btn btn-primary split-button-right"
                  onClick={handleEnrichClick}
                  disabled={pageState === "off"}
                  title="Import CSV and enrich existing profile data"
                >
                  <I.Upload /> Import
                </button>
              </div>
            ) : (
              <button
                className="btn btn-danger"
                onClick={() => {
                  stop();
                  onToast({ tone: "warn", text: "Capture stopped" });
                }}
              >
                <I.Stop /> Stop Capture
              </button>
            )}
          </div>
        </div>

        <div className="list-panel glass">
          <DataTable
            data={displayProfiles}
            columns={columns}
            getRowId={(p) => p.profileUrl}
            selectable
            selectedIds={selectedIds}
            onToggleRow={toggle}
            onToggleAllVisible={handleToggleAllVisible}
            searchKeys={["name", "title", "company", "location", "profileUrl"]}
            searchPlaceholder="Search name, title, company, location…"
            onRowClick={toggle}
            toolbar={
              <>
                <span
                  className="tip-host"
                  data-tip="The feature works best with sales navigator"
                >
                  <CaptureDetailsButton
                    count={selectedIds.size}
                    active={isVisiting}
                    onClick={handleStartDetailCapture}
                    onStop={handleStopDetailCapture}
                    disabled={selectedIds.size === 0 || isCapturing}
                    showInfoIcon
                  />
                </span>
                <DownloadCsvButton
                  filename={session?.name}
                  disabled={count === 0}
                  onClick={() => {
                    download(session?.name || "session");
                    onToast({ tone: "ok", text: `Exported ${count} profiles` });
                  }}
                />
              </>
            }
            emptyState={({ totalCount, hasQuery }) => (
              <div className="empty" style={{ padding: "40px 20px" }}>
                <div className="icon">
                  <I.Compass />
                </div>
                <h4>
                  {totalCount === 0
                    ? "No profiles in this session"
                    : "No matches"}
                </h4>
                <p>
                  {totalCount === 0
                    ? "Open a Sales Navigator lead list and click Start Capture. Profiles will stream in here as you scroll."
                    : hasQuery
                      ? "Try a different search term."
                      : "No matches."}
                </p>
              </div>
            )}
          />
          <Pagination
            currentPage={currentPage}
            totalPages={totalPages}
            pageSize={pageSize}
            onPageChange={(newPage) => {
              // Validate page number before setting
              const validPage = Math.max(1, Math.min(newPage, totalPages || 1));
              setCurrentPage(validPage);
            }}
            onPageSizeChange={(newSize) => {
              // Update page size and reset to page 1 atomically
              // This prevents race conditions between size and page changes
              setPageSize(newSize);
              setCurrentPage(1);
            }}
          />
        </div>
      </div>

      {/* Import error dialog ------------------------------------------ */}
      {importError && (
        <div className="modal-overlay" onClick={() => setImportError(null)}>
          <div
            className="modal import-error-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="import-error-title">
              <I.AlertCircle /> {importError.title}
            </div>
            <p className="import-error-detail">{importError.detail}</p>
            {importError.columns?.length > 0 && (
              <div className="import-error-columns">
                <span className="import-error-columns-label">
                  Columns in your file:
                </span>
                <div className="import-error-chips">
                  {importError.columns.map((col, i) => (
                    <code key={i} className="import-error-chip">
                      {col || "(blank)"}
                    </code>
                  ))}
                </div>
              </div>
            )}
            <div className="modal-actions" style={{ marginTop: 16 }}>
              <button
                className="btn btn-primary"
                onClick={() => setImportError(null)}
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}

      {/* New session dialog ------------------------------------------- */}
      {newSessionDialog && (
        <div
          className="modal-overlay"
          onClick={() => setNewSessionDialog(false)}
        >
          <div className="modal" onClick={(e) => e.stopPropagation()}>
            <h3>Start a new capture session</h3>
            <p>
              "{session?.name}" already has {count} profile
              {count === 1 ? "" : "s"}. Captures go into a fresh session so
              nothing is overwritten.
            </p>
            <input
              className="input"
              autoFocus
              placeholder="Session name (optional)"
              value={newSessionName}
              onChange={(e) => setNewSessionName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") confirmNewSession();
                else if (e.key === "Escape") setNewSessionDialog(false);
              }}
              style={{ width: "100%", marginTop: 8 }}
            />
            <div className="modal-actions" style={{ marginTop: 12 }}>
              <button
                className="btn"
                onClick={() => setNewSessionDialog(false)}
              >
                Cancel
              </button>
              <button className="btn btn-primary" onClick={confirmNewSession}>
                <I.Play /> Create &amp; capture
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sales Navigator recommendation warning ----------------------- */}
      {salesNavWarning && (
        <div className="modal-overlay" onClick={() => setSalesNavWarning(false)}>
          <div
            className="modal sn-warning-modal"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="sn-warning-icon">
              <I.Info />
            </div>
            <h3>Selected rows are LinkedIn-only</h3>
            <p>
              None of the selected profiles are from Sales Navigator. Detail
              capture still runs, but it works best with Sales Navigator
              profiles — you may get richer data there.
            </p>
            <div className="modal-actions">
              <button
                className="btn"
                onClick={() => setSalesNavWarning(false)}
              >
                Cancel
              </button>
              <button
                className="btn btn-info"
                onClick={() => {
                  setSalesNavWarning(false);
                  runDetailCapture();
                }}
              >
                <I.Bolt /> Capture anyway
              </button>
            </div>
          </div>
        </div>
      )}

      <Loader
        show={isSaving}
        minMs={1500}
        label="Saving profiles…"
        subLabel="Syncing with backend"
      />

      {creditModal.visible && (
        <CreditModal
          mode={creditModal.mode}
          profileCount={creditModal.data.profileCount}
          creditsNeeded={creditModal.data.creditsNeeded}
          currentBalance={creditModal.data.currentBalance}
          onConfirm={async () => {
            if (creditModal.data.onConfirm) {
              const result = await creditModal.data.onConfirm();
              if (result && result.success) {
                onToast({ tone: 'ok', text: `Saved ${result.savedCount} profiles` });
              } else if (result && !result.success) {
                onToast({ tone: 'warn', text: result.error || 'Save failed' });
              }
            }
          }}
          onCancel={() => {
            setCreditModal({ visible: false, mode: null, data: {} });
          }}
          isLoading={isSaving}
        />
      )}
    </div>
  );
}

function ConnectionDegreeBadge({ degree }) {
  const d = Math.min(degree, 3);
  return (
    <span style={{
      display: "inline-flex",
      alignItems: "center",
      alignSelf: "flex-start",
      fontSize: 8,
      fontWeight: 700,
      fontFamily: "var(--font-mono)",
      letterSpacing: 0.3,
      padding: "0px 4px",
      borderRadius: 3,
      lineHeight: "13px",
      color: "#c084fc",
      background: "rgba(192,132,252,0.13)",
      border: "1px solid rgba(192,132,252,0.32)",
    }}>
      {d}
    </span>
  );
}

// Stable hue from name for avatar gradient
function hashHue(s = "") {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h) % 360;
}

// Wrap a string field so empty values render as a muted dash.
function placeholder(value) {
  if (!value) return <span style={{ color: "var(--ink-3)" }}>–</span>;
  return value;
}

// Shown in the Email/Phone cells when the backend has no value: a muted lock
// icon indicating the field is unavailable rather than an empty dash.
function lockedCell() {
  return (
    <span
      className="locked-cell"
      title="No data available"
      aria-label="No data available"
    >
      <I.Lock />
    </span>
  );
}

// Renders the latest company from `experiences` with a hover tooltip listing
// every role + duration. Latest = first entry (LinkedIn returns most-recent first).
// The tooltip is rendered via portal with position:fixed so it escapes the
// table's overflow:auto clipping.
function CurrentCompanyCell({ experiences }) {
  const [pos, setPos] = useState(null); // { top, left, placement }
  const anchorRef = useRef(null);
  const list = Array.isArray(experiences)
    ? experiences.filter((e) => e && (e.company || e.title))
    : [];
  const current = list[0];
  const currentCompany = current?.company || current?.title || "–";

  const TOOLTIP_W = 320;
  const TOOLTIP_MAX_H = 280;
  const GAP = 6;

  const computePos = () => {
    const el = anchorRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const spaceBelow = vh - r.bottom;
    const placeAbove =
      spaceBelow < TOOLTIP_MAX_H + GAP + 16 && r.top > spaceBelow;
    const top = placeAbove
      ? Math.max(8, r.top - GAP)
      : Math.min(vh - 8, r.bottom + GAP);
    const left = Math.max(8, Math.min(r.left, vw - TOOLTIP_W - 8));
    setPos({ top, left, placement: placeAbove ? "above" : "below" });
  };

  useEffect(() => {
    if (!pos) return;
    const onScroll = () => setPos(null); // close on scroll/resize to avoid stale position
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("resize", onScroll);
    };
  }, [pos]);

  if (list.length === 0) {
    return <span style={{ color: "var(--ink-3)" }}>–</span>;
  }

  return (
    <>
      <span
        ref={anchorRef}
        style={{ display: "inline-block", cursor: "default" }}
        onMouseEnter={computePos}
        onMouseLeave={() => setPos(null)}
      >
        <span style={{ borderBottom: "1px dashed var(--line-strong)" }}>
          {currentCompany}
        </span>
        {list.length > 1 && (
          <span
            style={{
              marginLeft: 6,
              fontSize: 10,
              color: "var(--ink-3)",
              fontFamily: "var(--font-mono)",
              padding: "1px 5px",
              borderRadius: 3,
              background: "var(--line)",
            }}
          >
            +{list.length - 1}
          </span>
        )}
      </span>
      {pos &&
        createPortal(
          <div
            role="tooltip"
            style={{
              position: "fixed",
              zIndex: 9999,
              top: pos.top,
              left: pos.left,
              transform:
                pos.placement === "above" ? "translateY(-100%)" : "none",
              width: TOOLTIP_W,
              maxHeight: TOOLTIP_MAX_H,
              display: "flex",
              flexDirection: "column",
              padding: 10,
              background: "var(--bg-2)",
              border: "1px solid var(--line-strong)",
              borderRadius: "var(--r-md)",
              boxShadow: "var(--shadow-lg)",
              fontSize: 12,
              color: "var(--ink-1)",
            }}
          >
            <div
              style={{
                fontSize: 10,
                textTransform: "uppercase",
                letterSpacing: 0.6,
                color: "var(--ink-3)",
                fontFamily: "var(--font-mono)",
                marginBottom: 8,
                flexShrink: 0,
              }}
            >
              Experience · {list.length}
            </div>
            <ul
              onWheel={(e) => e.stopPropagation()}
              style={{
                listStyle: "none",
                margin: 0,
                padding: 0,
                display: "flex",
                flexDirection: "column",
                gap: 8,
                overflowY: "auto",
                overscrollBehavior: "contain",
                flex: "1 1 auto",
                minHeight: 0,
                paddingRight: 4,
              }}
            >
              {list.map((exp, i) => {
                const company = exp.company || "—";
                const title = exp.title || "";
                const duration = exp.duration || "";
                return (
                  <li
                    key={exp._id || i}
                    style={{ display: "flex", flexDirection: "column", gap: 2 }}
                  >
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        gap: 8,
                      }}
                    >
                      <span style={{ fontWeight: 600, color: "var(--ink-0)" }}>
                        {company}
                      </span>
                      {duration && (
                        <span
                          style={{
                            color: "var(--ink-3)",
                            fontFamily: "var(--font-mono)",
                            fontSize: 11,
                            whiteSpace: "nowrap",
                          }}
                        >
                          {duration}
                        </span>
                      )}
                    </div>
                    {title && (
                      <span style={{ color: "var(--ink-2)", fontSize: 11 }}>
                        {title}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>,
          document.body,
        )}
    </>
  );
}
