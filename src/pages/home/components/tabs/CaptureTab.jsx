/**
 * CaptureTab — the entire panel body. One surface, no tabs:
 *
 *   [ Filter ]  [ Search ]  [ Outreach ▾ Connect / Message ]
 *   [ table: ☑ | Name | Degree ]  ← profiles checked on LinkedIn (staged)
 *   [ Push to Spurly ]
 *
 * There's no manual "show checkboxes on LinkedIn" toggle anymore — it's
 * turned on automatically the first time this panel mounts, so profile
 * checkboxes are just always there on the page. One less control, one less
 * thing to explain.
 *
 * Why there's no separate Outreach tab: that tab used to read back a saved
 * People list from the database, which meant a profile had to be pushed
 * before you could do anything with it. Here, Connect/Message act directly
 * on the rows you just captured — selecting a subset and choosing an
 * Outreach action pushes exactly that subset to Spurly (creating the Person
 * record so the send can be tracked/deduped/budgeted the same as before),
 * then immediately fires the send. Push and Outreach are two different exits
 * for the same staged list, not two different data sources.
 *
 * The Select-all + Push controls also appear as a bar injected directly on
 * the LinkedIn page (lemlist-style) — this panel mirrors the same staged
 * list.
 */
import React, { useState, useMemo, useRef, useEffect } from 'react';
import * as I from 'core/components/Icon/Icon.jsx';
import DataTable from 'core/components/DataTable/DataTable.jsx';
import Loader from 'core/components/Loader/Loader.jsx';
import CreditModal from 'shared/features/credits/components/CreditModal.jsx';
import TemplatePickerSheet from '../TemplatePickerSheet.jsx';
import { usePeopleCampaignSend } from '../../hooks/usePeopleCampaignSend.js';
import { splitByEligibility } from 'shared/utils/outreachEligibility.js';

function degreeLabel(d) {
  if (d === 1) return '1st';
  if (d === 2) return '2nd';
  if (d === 3) return '3rd';
  return '—';
}

const DEGREES = [1, 2, 3];
const ACTION_LABEL = { connection: 'connection request', message: 'message' };
const CONNECTION_NOTE_MAX = 300;
const MESSAGE_BODY_MAX = 2000;

/**
 * One node in the send pipeline's timeline rail: a dot per recipient,
 * connected by a line to the row above/below, so a running send reads as a
 * single flowing pipeline rather than an isolated status column per row.
 *
 *   queued  — dim dot, static line (hasn't been reached yet)
 *   active  — pulsing accent dot, flowing dashed line (being sent right now)
 *   sent    — solid green dot with a check
 *   failed  — solid red dot with an X
 *   idle    — send stopped before reaching this row
 */
function FlowNode({ state, isFirst, isLast }) {
  return (
    <div style={{ position: 'absolute', inset: 0 }}>
      {!isFirst && (
        <span
          className={`flow-line flow-line--${state}`}
          style={{ top: 0, bottom: '50%' }}
        />
      )}
      {!isLast && (
        <span
          className={`flow-line flow-line--${state}`}
          style={{ top: '50%', bottom: 0 }}
        />
      )}
      <span className={`flow-dot flow-dot--${state}`}>
        {state === 'sent' && <I.Check style={{ width: 8, height: 8 }} />}
        {state === 'failed' && <I.X style={{ width: 8, height: 8 }} />}
      </span>
    </div>
  );
}

/** Small multi-select dropdown: filter the staged list by degree. */
function DegreeFilter({ selected, onChange }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const toggle = (d) => {
    const next = new Set(selected);
    next.has(d) ? next.delete(d) : next.add(d);
    onChange(next);
  };

  const label = selected.size === 0 || selected.size === DEGREES.length
    ? 'All degrees'
    : DEGREES.filter((d) => selected.has(d)).map(degreeLabel).join(', ');

  return (
    <div ref={ref} style={{ position: 'relative', flex: '0 0 auto' }}>
      <button
        type="button"
        className="btn btn-ghost btn-sm"
        onClick={() => setOpen((v) => !v)}
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          whiteSpace: 'nowrap',
          border: '1px solid var(--line)',
        }}
      >
        <I.Filter style={{ width: 12, height: 12, opacity: 0.75 }} />
        {label}
        <span style={{ fontSize: 10, opacity: 0.7 }}>▾</span>
      </button>
      {open && (
        <div
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            left: 0,
            zIndex: 30,
            minWidth: 140,
            background: 'var(--bg-1)',
            border: '1px solid var(--line)',
            borderRadius: 10,
            boxShadow: '0 8px 24px rgba(0,0,0,0.15)',
            padding: 6,
          }}
        >
          {DEGREES.map((d) => (
            <label
              key={d}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '6px 8px',
                borderRadius: 6,
                cursor: 'pointer',
                fontSize: 12.5,
              }}
            >
              <input type="checkbox" checked={selected.has(d)} onChange={() => toggle(d)} />
              {degreeLabel(d)} degree
            </label>
          ))}
          {selected.size > 0 && (
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onChange(new Set())}
              style={{ width: '100%', marginTop: 4, fontSize: 11.5 }}
            >
              Clear filter
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * Outreach button — hover or click reveals Connect / Message. Sits in the
 * table toolbar (right of search), so it's compact and opens DOWNWARD, unlike
 * the old footer placement.
 */
function OutreachMenu({ disabled, onPick }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const closeTimer = useRef(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, [open]);

  const scheduleClose = () => {
    closeTimer.current = setTimeout(() => setOpen(false), 150);
  };
  const cancelClose = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  };

  return (
    <div
      ref={ref}
      style={{ position: 'relative', flex: '0 0 auto' }}
      onMouseEnter={() => { cancelClose(); if (!disabled) setOpen(true); }}
      onMouseLeave={scheduleClose}
    >
      <button
        type="button"
        className="btn btn-primary btn-sm"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        style={{ display: 'flex', alignItems: 'center', gap: 6, whiteSpace: 'nowrap' }}
      >
        <I.Send style={{ width: 12, height: 12 }} /> Outreach
        <span style={{ fontSize: 10, opacity: 0.85 }}>▾</span>
      </button>
      {open && !disabled && (
        <div
          onMouseEnter={cancelClose}
          onMouseLeave={scheduleClose}
          style={{
            position: 'absolute',
            top: 'calc(100% + 4px)',
            right: 0,
            zIndex: 30,
            minWidth: 150,
            background: 'var(--bg-1)',
            border: '1px solid var(--line)',
            borderRadius: 10,
            boxShadow: '0 8px 24px rgba(0,0,0,0.18)',
            overflow: 'hidden',
          }}
        >
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => { setOpen(false); onPick('connection'); }}
            style={{ width: '100%', borderRadius: 0, justifyContent: 'flex-start', gap: 8 }}
          >
            <I.Plus /> Connect
          </button>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => { setOpen(false); onPick('message'); }}
            style={{ width: '100%', borderRadius: 0, justifyContent: 'flex-start', gap: 8 }}
          >
            <I.Send /> Message
          </button>
        </div>
      )}
    </div>
  );
}

export default function CaptureTab({ capture, onToast, pageState }) {
  const {
    staged,
    stagedCount,
    stagedSelectedIds,
    toggleStaged,
    setStagedSelectionFromList,
    linkedInToggleEnabled,
    setLinkedInToggleEnabled,
    isPushing,
    push,
    pushSubset,
    removeStagedByUrls,
    creditModal,
    setCreditModal,
  } = capture;

  const send = usePeopleCampaignSend();

  const [degreeFilter, setDegreeFilter] = useState(new Set());
  const [pendingAction, setPendingAction] = useState(null); // { action, eligible }
  const [notice, setNotice] = useState(null);
  const [isSendingPush, setIsSendingPush] = useState(false);
  // Re-entrancy guards. State updates are async, so a fast double-click can
  // get two invocations past the same state check — these close that window.
  const sendInFlightRef = useRef(false);
  const outreachCheckRef = useRef(false);

  // No manual switch anymore — checkbox injection is just always on.
  useEffect(() => {
    if (!linkedInToggleEnabled) setLinkedInToggleEnabled(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const filteredStaged = useMemo(() => {
    if (degreeFilter.size === 0) return staged;
    return staged.filter((p) => degreeFilter.has(p.connectionDegree));
  }, [staged, degreeFilter]);

  const selectedStaged = useMemo(
    () => staged.filter((p) => stagedSelectedIds.has(p.profileUrl)),
    [staged, stagedSelectedIds],
  );

  const handlePush = async () => {
    const result = await push();
    if (result.success) {
      onToast({ tone: 'ok', text: `Pushed ${result.savedCount} lead${result.savedCount === 1 ? '' : 's'} to Spurly` });
    } else if (result.error && result.error !== 'Insufficient credits') {
      onToast({ tone: 'warn', text: result.error });
    }
  };

  const requestOutreach = async (action) => {
    if (outreachCheckRef.current || pendingAction) return;
    setNotice(null);
    if (selectedStaged.length === 0) {
      onToast?.({ tone: 'warn', text: 'Select at least one profile first' });
      return;
    }

    const { eligible, reason } = splitByEligibility(selectedStaged, action);
    if (eligible.length === 0) {
      // Prefer the per-person breakdown splitByEligibility already built — a
      // blanket "only 2nd/3rd-degree" line is misleading when the real cause
      // was, say, rows captured from the connections page.
      onToast?.({
        tone: 'warn',
        text: reason || (action === 'connection'
          ? "None selected are connectable — LinkedIn only allows connecting to 2nd/3rd-degree profiles."
          : 'LinkedIn only allows messaging 1st-degree connections.'),
      });
      return;
    }

    // Check whether the SEND itself (credits for the action + today's plan
    // limit) can even go through BEFORE touching anything, so a user who
    // can't send is told immediately rather than after their profiles have
    // already been pushed. Note this can't cover everything the backend
    // enforces at launch (the weekly invite budget in particular), which is
    // why the send step below also keeps rows staged until it truly starts.
    outreachCheckRef.current = true;
    let eligibility;
    try {
      eligibility = await send.checkSendEligibility({ count: eligible.length, actionType: action });
    } finally {
      outreachCheckRef.current = false;
    }
    if (!eligibility.ok) {
      onToast?.({ tone: 'warn', text: eligibility.error });
      return;
    }

    if (reason) setNotice(reason);

    setPendingAction({ action, eligible });
  };

  const handleTemplateChosen = async (template) => {
    // Guard against a double-fire (fast double-click on a template): both
    // calls can read the same `pendingAction` before React re-renders, which
    // would push and send the same batch twice.
    if (sendInFlightRef.current) return;
    const pending = pendingAction;
    setPendingAction(null);
    if (!pending) return;
    const { action } = pending;
    if (!template && action === 'message') return; // a message needs a body

    // Re-validate against what's staged RIGHT NOW. The template sheet covers
    // this panel but not the LinkedIn page, so the user can uncheck cards (or
    // the page can drop them) while it's open — without this, a deselected
    // profile would still get pushed and contacted.
    const stillStaged = new Set(staged.map((p) => p.profileUrl));
    const eligible = pending.eligible.filter((p) => stillStaged.has(p.profileUrl));
    if (eligible.length === 0) {
      onToast?.({ tone: 'warn', text: 'Those profiles are no longer selected — nothing to send.' });
      return;
    }
    if (eligible.length < pending.eligible.length) {
      onToast?.({
        tone: 'warn',
        text: `${pending.eligible.length - eligible.length} profile(s) were deselected — sending to the remaining ${eligible.length}.`,
      });
    }

    const content = String(template?.content || '');
    const limit = action === 'connection' ? CONNECTION_NOTE_MAX : MESSAGE_BODY_MAX;
    const trimmed = content.slice(0, limit);
    if (content.length > limit) {
      onToast?.({
        tone: 'warn',
        text: `Template trimmed to ${limit} characters for this ${ACTION_LABEL[action]}.`,
      });
    }

    sendInFlightRef.current = true;
    setIsSendingPush(true);
    try {
      // Push exactly this batch first — this is what creates the Person
      // record the send/outreach-event log needs. Anything not selected for
      // this Outreach action stays staged, untouched.
      //
      // `removeStaged: false` is deliberate: the rows stay in the staged list
      // until the send has actually STARTED. If anything between here and
      // there fails, the selection is still sitting in the panel ready to
      // retry, instead of disappearing with nothing sent. Re-pushing an
      // already-pushed profile is idempotent (upsert) and costs no credits,
      // so a retry is free.
      const pushResult = await pushSubset(eligible, { removeStaged: false });
      if (!pushResult.success) {
        if (pushResult.error && pushResult.error !== 'Insufficient credits') {
          onToast?.({ tone: 'warn', text: pushResult.error });
        }
        return;
      }

      const people = eligible
        .map((p) => ({ ...p, _id: pushResult.idByUrl?.[String(p.profileUrl).trim()] }))
        .filter((p) => p._id);

      if (people.length === 0) {
        onToast?.({ tone: 'warn', text: 'Saved to Spurly, but no matching records came back — try the send again.' });
        return;
      }
      if (people.length < eligible.length) {
        onToast?.({
          tone: 'warn',
          text: `${eligible.length - people.length} profile(s) couldn't be matched after saving and were skipped.`,
        });
      }

      // No onToast passed through here: on failure we want our own message
      // below (which explains the profiles are still safely saved), not the
      // hook's generic "couldn't start sending" toast layered on top of it.
      const result = await send.startSending({
        people,
        actionType: action,
        connectionNote: action === 'connection' ? trimmed : '',
        messageSubject: action === 'message' ? String(template.subject || '').slice(0, 200) : '',
        messageBody: action === 'message' ? trimmed : '',
      });

      if (result?.started) {
        // Only now do the rows leave the staged list — the run view takes
        // over displaying them from here.
        await removeStagedByUrls(people.map((p) => p.profileUrl));
        onToast?.({
          tone: 'ok',
          text: `Sending ${people.length} ${ACTION_LABEL[action]}${people.length === 1 ? '' : 's'}…`,
        });
      } else {
        // Pre-flight should catch credits/daily-limit before we get here, but
        // a mid-flow balance change, the weekly invite budget (enforced only
        // at launch) or a worker conflict can still reject the start. The
        // profiles are saved in Spurly AND still staged here, so the user can
        // simply try again.
        onToast?.({
          tone: 'warn',
          text: `${result?.error || "Couldn't start the send"} — saved to Spurly and still selected here, so you can retry.`,
        });
      }
    } finally {
      sendInFlightRef.current = false;
      setIsSendingPush(false);
    }
  };

  // Once a send is running (or just finished), the rows that were pushed for
  // it are gone from `staged` — pushSubset removed them, since they're now
  // real Person records mid-send, not un-pushed captures. Showing the
  // (now-empty) staged list at that point reads as "my selection vanished".
  // Instead, swap the table over to the actual recipients with a live status
  // column, same idea the old Outreach tab used.
  const showingRun = send.recipients.length > 0 && (send.isSending || send.finished);
  const tableData = showingRun ? send.recipients : filteredStaged;

  // A finished run holds the table until the user hits Done. If they've moved
  // on and started checking new profiles on LinkedIn, that summary is stale
  // and actively in the way — those new captures would be invisible. Drop
  // back to the capture list automatically once new rows show up.
  useEffect(() => {
    if (send.finished && !send.isSending && staged.length > 0) {
      send.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [staged.length, send.finished, send.isSending]);

  /** queued | active | sent | failed | idle, for the FlowNode rail. */
  const nodeState = (person, rowIndex) => {
    const result = send.results[person.profileUrl];
    if (result) return result.success ? 'sent' : 'failed';
    if (!send.isSending) return 'idle'; // stopped before reaching this row
    return rowIndex === send.current ? 'active' : 'queued';
  };

  const columns = [
    showingRun && {
      key: 'flow',
      header: '',
      width: 32,
      cellStyle: () => ({ position: 'relative', height: 44, padding: 0 }),
      render: (p, rowIndex) => (
        <FlowNode
          state={nodeState(p, rowIndex)}
          isFirst={rowIndex === 0}
          isLast={rowIndex === tableData.length - 1}
        />
      ),
    },
    {
      key: 'name',
      header: 'Name',
      minWidth: 160,
      render: (p) => (
        <span style={{ fontWeight: 500 }}>{p.name || <span style={{ color: 'var(--ink-3)' }}>Unknown</span>}</span>
      ),
    },
    showingRun
      ? {
          key: 'sendStatus',
          header: 'Status',
          width: 74,
          render: (p, rowIndex) => {
            const state = nodeState(p, rowIndex);
            const META = {
              sent: { label: 'Sent', color: 'var(--good)' },
              failed: { label: 'Failed', color: 'var(--danger)' },
              active: { label: 'Sending…', color: 'var(--accent)' },
              queued: { label: 'Queued', color: 'var(--ink-3)' },
              idle: { label: 'Not sent', color: 'var(--ink-3)' },
            };
            const meta = META[state];
            const result = send.results[p.profileUrl];
            return (
              <span
                title={result?.error || undefined}
                style={{ fontSize: 11, fontWeight: 600, color: meta.color }}
              >
                {meta.label}
              </span>
            );
          },
        }
      : {
          key: 'connectionDegree',
          header: 'Degree',
          width: 80,
          align: 'left',
          render: (p) => (
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                fontFamily: 'var(--font-mono)',
                color: p.connectionDegree ? 'var(--accent)' : 'var(--ink-3)',
              }}
            >
              {degreeLabel(p.connectionDegree)}
            </span>
          ),
        },
  ].filter(Boolean);

  const busy = isPushing || isSendingPush || send.isSending;

  return (
    <div className="capture-only" style={{ position: 'relative', minWidth: 0 }}>
      {notice && !busy && <div className="hidden-note">{notice}</div>}

      {/* Staged profiles — Name + Degree, filterable, selectable */}
      <div className="capture-table">
        <DataTable
          data={tableData}
          columns={columns}
          getRowId={(p) => p.profileUrl}
          searchKeys={showingRun ? undefined : ['name']}
          searchPlaceholder="Search…"
          selectable={!showingRun}
          selectedIds={stagedSelectedIds}
          onToggleRow={toggleStaged}
          onToggleAllVisible={(rows, allSelected) =>
            setStagedSelectionFromList(rows, allSelected ? 'remove' : 'add')
          }
          locked={busy}
          toolbarStart={!showingRun && <DegreeFilter selected={degreeFilter} onChange={setDegreeFilter} />}
          toolbar={
            !showingRun && (
              <OutreachMenu
                disabled={busy || selectedStaged.length === 0}
                onPick={requestOutreach}
              />
            )
          }
          emptyState={() => (
            <div className="empty" style={{ padding: '36px 20px' }}>
              <div className="icon"><I.Compass /></div>
              <h4>{staged.length === 0 ? 'No profiles selected' : 'No profiles match this filter'}</h4>
              <p>
                {staged.length === 0
                  ? 'Check profiles on the LinkedIn page — they\'ll appear here.'
                  : 'Try a different degree filter.'}
              </p>
            </div>
          )}
        />
      </div>

      {/* Push pinned to the bottom — Outreach lives in the table toolbar above */}
      <div className="capture-footer">
        <button
          className="btn btn-primary push-btn"
          onClick={handlePush}
          disabled={busy || stagedCount === 0}
        >
          {isPushing && !isSendingPush ? 'Pushing…' : <><I.Bolt /> Push {stagedCount > 0 ? stagedCount : ''} to Spurly</>}
        </button>
      </div>

      <Loader
        show={(isPushing || isSendingPush) && !send.isSending}
        minMs={800}
        label={isSendingPush ? 'Pushing selected profiles…' : 'Pushing to Spurly…'}
        subLabel={isSendingPush ? 'Preparing to send' : 'Saving to your People list'}
      />

      {(send.isSending || send.finished) && (
        <div className="page-banner" style={{ marginTop: 8 }}>
          <span className="led" />
          <div style={{ flex: 1 }}>
            {send.isSending ? (
              <span>
                Sending {ACTION_LABEL[send.actionType]}s — <b>{send.current}</b> / {send.total}
              </span>
            ) : (
              <span>
                Finished — <b>{send.sentCount}</b> sent
                {send.failedCount > 0 ? `, ${send.failedCount} failed` : ''}
              </span>
            )}
            {/* The backend can enroll fewer people than we handed it — the
                weekly invite budget is the usual reason. Without this the
                extra rows would just sit at "Not sent" with no explanation. */}
            {send.notEnrolledCount > 0 && (
              <div style={{ fontSize: 11, color: 'var(--ink-3)', marginTop: 2 }}>
                {send.notEnrolledCount} not queued — likely this week's invite limit.
              </div>
            )}
          </div>
          {send.isSending ? (
            <button className="btn btn-ghost btn-sm" onClick={send.stopSending}>
              <I.Stop /> Stop
            </button>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={send.reset}>
              Done
            </button>
          )}
        </div>
      )}

      {creditModal.visible && (
        <CreditModal
          mode={creditModal.mode}
          profileCount={creditModal.data.profileCount}
          creditsNeeded={creditModal.data.creditsNeeded}
          currentBalance={creditModal.data.currentBalance}
          onConfirm={() => setCreditModal({ visible: false, mode: null, data: {} })}
          onCancel={() => setCreditModal({ visible: false, mode: null, data: {} })}
          isLoading={busy}
        />
      )}

      {pendingAction && (
        <TemplatePickerSheet
          action={pendingAction.action}
          recipientCount={pendingAction.eligible.length}
          onPick={handleTemplateChosen}
          onCancel={() => {
            setPendingAction(null);
            setNotice(null);
          }}
        />
      )}
    </div>
  );
}
