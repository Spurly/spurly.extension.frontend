/**
 * OutreachTab — pick people from the saved list and send to them in bulk.
 *
 *   [ search ]                              [ Connect ] [ Message ]
 *   [ table: ☑ | Name | Status | Company ]
 *   [ pagination — 50 per page, server-side ]
 *
 * Sends are routed through a real campaign (created by the background worker),
 * so every result lands in the outreach event log — the same pipeline a
 * web-launched campaign uses. That's what keeps the status pills, the dedupe
 * guard and the weekly invite budget honest.
 *
 * While a send runs the table locks and shows only the recipients, each row
 * reporting its own live result.
 */
import React, { useState, useMemo } from 'react';
import * as I from 'core/components/Icon/Icon.jsx';
import DataTable from 'core/components/DataTable/DataTable.jsx';
import TemplatePickerSheet from '../TemplatePickerSheet.jsx';
import { usePeopleList } from '../../hooks/usePeopleList.js';
import { usePeopleCampaignSend } from '../../hooks/usePeopleCampaignSend.js';
import { describeOutreach, hasPendingInvite, isConnected } from 'shared/utils/outreachStatus.js';

/**
 * Can a connection request to this person possibly succeed?
 *
 * Two ways it can't: they're already connected, or an earlier invite is still
 * outstanding. Both are rejected by LinkedIn, so sending would spend a credit
 * for a guaranteed failure.
 *
 * Uses `isConnected` rather than `connectionDegree === 1` because that field
 * goes stale — someone who accepted an invite still reads as 2nd degree until
 * they're re-scraped, and we'd otherwise re-invite an existing connection.
 */
const isUnsendableConnection = (person) => isConnected(person) || hasPendingInvite(person);

const ACTION_LABEL = {
  connection: 'connection request',
  message: 'message',
};

// Mirror of the Campaign schema's maxlength on connectionNote / messageBody.
const CONNECTION_NOTE_MAX = 300;
const MESSAGE_BODY_MAX = 2000;

const ELLIPSIS = {
  fontWeight: 500,
  overflow: 'hidden',
  textOverflow: 'ellipsis',
  whiteSpace: 'nowrap',
  minWidth: 0,
};

function StatusPill({ person }) {
  const { label, color, bg, relative } = describeOutreach(person.outreach, {
    connectedAt: person.connectedAt,
  });
  return (
    <span
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        padding: '2px 8px',
        borderRadius: 999,
        fontSize: 11,
        fontWeight: 600,
        whiteSpace: 'nowrap',
        color,
        background: bg,
      }}
    >
      {label}
      {relative && (
        <span style={{ opacity: 0.7, fontFamily: 'var(--font-mono)', fontWeight: 500 }}>
          {relative}
        </span>
      )}
    </span>
  );
}

/** Per-row live outcome while a send is running. */
function SendStatusCell({ person, results, isSending }) {
  const result = results[person.profileUrl];

  if (!result) {
    return (
      <span
        style={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 6,
          fontSize: 11,
          color: 'var(--ink-3)',
        }}
      >
        <span
          style={{
            width: 6,
            height: 6,
            borderRadius: '50%',
            background: 'var(--ink-3)',
            opacity: isSending ? 1 : 0.4,
            animation: isSending ? 'pulse 1.4s ease-in-out infinite' : 'none',
          }}
        />
        {isSending ? 'Queued' : 'Not sent'}
      </span>
    );
  }

  return (
    <span
      title={result.error || undefined}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        gap: 5,
        fontSize: 11,
        fontWeight: 600,
        color: result.success ? 'var(--good)' : 'var(--danger)',
      }}
    >
      {result.success ? <I.Check /> : <I.AlertCircle />}
      {result.success ? 'Sent' : 'Failed'}
    </span>
  );
}

export default function OutreachTab({ onToast }) {
  const list = usePeopleList({ pageSize: 50 });
  const send = usePeopleCampaignSend();

  // Selection is keyed by _id (what the campaign API needs); the row objects
  // are kept alongside so a selection spanning pages survives paging.
  const [selectedById, setSelectedById] = useState(new Map());
  const [pendingAction, setPendingAction] = useState(null); // 'connection' | 'message'
  const [notice, setNotice] = useState(null);

  const selectedPeople = useMemo(() => Array.from(selectedById.values()), [selectedById]);
  const selectedIds = useMemo(() => new Set(selectedById.keys()), [selectedById]);

  const locked = send.isSending;
  // The run view needs the recipient rows to render. If the panel was closed
  // mid-send and reopened, the background is still working but this component
  // lost the list — fall back to the normal (locked) table rather than an
  // empty one.
  const showingRun = send.recipients.length > 0 && (send.isSending || send.finished);
  const runningHeadless = send.isSending && !showingRun;

  const toggleRow = (person) => {
    setSelectedById((prev) => {
      const next = new Map(prev);
      if (next.has(person._id)) next.delete(person._id);
      else next.set(person._id, person);
      return next;
    });
  };

  // Select-all covers every visible row, contacted or not. Sends that can't
  // succeed are filtered later, at send time, rather than by making rows
  // unselectable here.
  const toggleAllVisible = (rows, allSelected) => {
    setSelectedById((prev) => {
      const next = new Map(prev);
      rows.forEach((row) => {
        if (allSelected) next.delete(row._id);
        else next.set(row._id, row);
      });
      return next;
    });
  };

  const clearSelection = () => setSelectedById(new Map());

  const requestSend = (action) => {
    setNotice(null);
    if (selectedPeople.length === 0) {
      onToast?.({ tone: 'warn', text: 'Select at least one person first' });
      return;
    }

    // A connection request fails for anyone who is already 1st-degree or has
    // an invite still outstanding, so drop them up front and say so rather
    // than burning sends and credits on requests LinkedIn will reject.
    if (action === 'connection') {
      const skippable = selectedPeople.filter(isUnsendableConnection);
      if (skippable.length === selectedPeople.length) {
        onToast?.({
          tone: 'warn',
          text: 'Everyone selected is already connected or has a pending invite',
        });
        return;
      }
      if (skippable.length > 0) {
        const connected = skippable.filter(isConnected).length;
        const pending = skippable.length - connected;
        const parts = [];
        if (connected > 0) parts.push(`${connected} already connected`);
        if (pending > 0) parts.push(`${pending} with an invite still pending`);
        setNotice(`Skipping ${parts.join(' and ')}.`);
      }
    }

    // LinkedIn only lets you message 1st-degree connections. This WARNS but
    // never filters: `connectionDegree` is a snapshot from scrape time, so
    // someone who accepted an invite can look 2nd-degree while being perfectly
    // messageable. Attempting a send costs nothing when it fails (credits are
    // charged only on success), whereas wrongly skipping a real connection
    // silently loses a message the user meant to send.
    if (action === 'message') {
      // A pending invite counts as "might work": they may well have accepted
      // since the last sweep, which is exactly the case where the stored
      // degree lies. Blocking on it would refuse to message real connections.
      const couldWork = selectedPeople.filter((p) => isConnected(p) || hasPendingInvite(p));

      if (couldWork.length === 0) {
        // Nobody selected is connected OR has an invite outstanding, so there's
        // no plausible route to a delivered message. Safe to refuse: this is
        // the "picked fresh 2nd-degree leads and hit Message" case, where
        // proceeding would grind through a long run of certain failures.
        onToast?.({
          tone: 'warn',
          text: 'LinkedIn only allows messaging 1st-degree connections',
        });
        return;
      }

      const unlikely = selectedPeople.length - couldWork.length;
      if (unlikely > 0) {
        setNotice(
          `${unlikely} selected ${unlikely === 1 ? 'person is' : 'people are'} not a 1st-degree connection — those sends will fail.`,
        );
      }
    }

    setPendingAction(action);
  };

  // `template` is null when the user chose "send without a note".
  const handleTemplateChosen = async (template) => {
    const action = pendingAction;
    setPendingAction(null);
    if (!action) return;
    if (!template && action === 'message') return; // a message needs a body

    // Must match the rule requestSend previewed, or the notice would promise a
    // skip that never happened.
    const people =
      action === 'connection'
        ? selectedPeople.filter((p) => !isUnsendableConnection(p))
        : selectedPeople;

    if (people.length === 0) {
      onToast?.({ tone: 'warn', text: 'Nothing left to send after filtering' });
      return;
    }

    // The picker can hand back a template of either type, and template content
    // allows up to 5000 chars while the campaign fields cap at 300 (note) and
    // 2000 (body). Trim here so an oversized template produces a clear warning
    // instead of a schema validation error from the create call.
    const content = String(template?.content || '');
    const limit = action === 'connection' ? CONNECTION_NOTE_MAX : MESSAGE_BODY_MAX;
    const trimmed = content.slice(0, limit);
    if (content.length > limit) {
      onToast?.({
        tone: 'warn',
        text: `Template trimmed to ${limit} characters for this ${ACTION_LABEL[action]}.`,
      });
    }

    const result = await send.startSending(
      {
        people,
        actionType: action,
        connectionNote: action === 'connection' ? trimmed : '',
        messageSubject:
          action === 'message' ? String(template.subject || '').slice(0, 200) : '',
        messageBody: action === 'message' ? trimmed : '',
      },
      onToast,
    );

    if (result?.started) {
      onToast?.({
        tone: 'ok',
        text: `Sending ${people.length} ${ACTION_LABEL[action]}${people.length === 1 ? '' : 's'}…`,
      });
    }
  };

  const finishRun = () => {
    send.reset();
    clearSelection();
    list.refresh();
  };

  // Mid-run the table shows only the recipients so progress is readable.
  const tableData = showingRun ? send.recipients : list.people;

  // Two columns only. The panel is ~500px wide, so a third column forced a
  // horizontal scrollbar and clipped the header — title and company now share
  // one truncated subtitle line under the name instead.
  const columns = useMemo(
    () => [
      {
        key: 'name',
        header: 'Name',
        // No width: with tableLayout 'fixed' this soaks up whatever the status
        // column doesn't use.
        render: (p) => {
          const subtitle = [p.title, p.company].filter(Boolean).join(' · ');
          return (
            <div style={{ minWidth: 0 }}>
              <div
                style={p.profileUrl ? { ...ELLIPSIS, cursor: 'pointer' } : ELLIPSIS}
                title={p.profileUrl ? `Open ${p.name || 'profile'} on LinkedIn` : p.name || undefined}
                onClick={
                  p.profileUrl
                    ? (e) => {
                        e.stopPropagation();
                        chrome.tabs.create({ url: p.profileUrl });
                      }
                    : undefined
                }
                onMouseEnter={(e) => {
                  if (p.profileUrl) e.currentTarget.style.textDecoration = 'underline';
                }}
                onMouseLeave={(e) => {
                  if (p.profileUrl) e.currentTarget.style.textDecoration = 'none';
                }}
              >
                {p.name || <span style={{ color: 'var(--ink-3)' }}>Unknown</span>}
              </div>
              {subtitle && (
                <div
                  style={{ ...ELLIPSIS, fontWeight: 400, fontSize: 11, color: 'var(--ink-3)' }}
                  title={subtitle}
                >
                  {subtitle}
                </div>
              )}
            </div>
          );
        },
      },
      showingRun
        ? {
            key: 'sendStatus',
            header: 'Progress',
            width: 104,
            render: (p) => (
              <SendStatusCell person={p} results={send.results} isSending={send.isSending} />
            ),
          }
        : {
            key: 'outreach',
            header: 'Status',
            width: 132,
            render: (p) => <StatusPill person={p} />,
          },
    ],
    [showingRun, send.results, send.isSending],
  );

  const progressPct = send.total > 0 ? Math.round((send.current / send.total) * 100) : 0;

  // `.capture-only` is the same flex-column layout CaptureTab uses (banner /
  // flexing table / pinned footer). Deliberately NOT `.tab-panel`, which
  // embed-theme.css forces to `display:block`.
  // `position: relative` anchors the template sheet (absolute, inset 0) to this
  // tab rather than the page. `minWidth: 0` stops a wide child from pushing the
  // panel horizontally.
  return (
    <div className="capture-only" style={{ position: 'relative', minWidth: 0 }}>
      {/* Run banner */}
      {runningHeadless ? (
        <div className="page-banner">
          <span className="led" />
          <div style={{ flex: 1 }}>
            A send is running in the background — reopen progress from the web app,
            or stop it here.
          </div>
          <button className="btn btn-ghost btn-sm" onClick={send.stopSending}>
            <I.Stop /> Stop
          </button>
        </div>
      ) : showingRun ? (
        <div className="page-banner">
          <span className="led" />
          <div style={{ flex: 1, minWidth: 0 }}>
            {send.isSending ? (
              <span>
                Sending {ACTION_LABEL[send.actionType]}s — <b>{send.current}</b> /{' '}
                {send.total}
              </span>
            ) : (
              <span>
                Finished — <b>{send.sentCount}</b> sent
                {send.failedCount > 0 ? `, ${send.failedCount} failed` : ''}
              </span>
            )}
            <div
              style={{
                marginTop: 6,
                height: 4,
                borderRadius: 999,
                // Theme var, not a hardcoded white — the panel is white in the
                // embedded (light) theme, where a white track is invisible.
                background: 'var(--line-strong)',
                overflow: 'hidden',
              }}
            >
              <div
                style={{
                  height: '100%',
                  width: `${send.isSending ? progressPct : 100}%`,
                  background: send.failedCount > 0 && !send.isSending ? 'var(--warn)' : 'var(--accent)',
                  transition: 'width 300ms var(--ease)',
                }}
              />
            </div>
          </div>
          {send.isSending ? (
            <button className="btn btn-ghost btn-sm" onClick={send.stopSending}>
              <I.Stop /> Stop
            </button>
          ) : (
            <button className="btn btn-primary btn-sm" onClick={finishRun}>
              Done
            </button>
          )}
        </div>
      ) : (
        <div className="page-banner">
          <span className="led" />
          <div style={{ flex: 1 }}>
            {list.total > 0 ? (
              <span>
                <b>{list.total}</b> people saved ·{' '}
                {selectedPeople.length > 0 ? (
                  <>
                    <b>{selectedPeople.length}</b> selected
                  </>
                ) : (
                  'select people to send'
                )}
              </span>
            ) : (
              <span>No saved people yet — capture some on the Capture tab</span>
            )}
          </div>
          {selectedPeople.length > 0 && (
            <button className="btn btn-ghost btn-sm" onClick={clearSelection}>
              Clear
            </button>
          )}
        </div>
      )}

      {notice && !send.isSending && (
        <div className="hidden-note">{notice}</div>
      )}

      {list.error && !showingRun && (
        <div className="error-message">
          <I.AlertCircle /> {list.error}
        </div>
      )}

      {/* People table */}
      <div className="capture-table">
        <DataTable
          data={tableData}
          columns={columns}
          getRowId={(p) => p._id}
          // Checkboxes stay visible during a run so the locked table still
          // reads as "these are the people being sent to".
          selectable
          selectedIds={selectedIds}
          onToggleRow={toggleRow}
          onToggleAllVisible={toggleAllVisible}
          // Every row is selectable, including people already contacted.
          // Re-messaging someone is a normal follow-up, and blocking selection
          // outright made "select all" quietly mean "select all the untouched
          // ones". Sends that genuinely can't succeed (a pending invite, a
          // 1st-degree connection) are filtered at SEND time in requestSend,
          // where the reason can actually be explained.
          locked={locked}
          fixedLayout
          searchValue={list.search}
          onSearchChange={showingRun ? undefined : list.changeSearch}
          searchPlaceholder="Search people…"
          pagination={
            showingRun
              ? undefined
              : {
                  currentPage: list.page,
                  totalPages: list.totalPages,
                  pageSize: list.pageSize,
                  onPageChange: list.goToPage,
                  onPageSizeChange: list.changePageSize,
                }
          }
          emptyState={() => (
            <div className="empty" style={{ padding: '36px 20px' }}>
              <div className="icon">
                <I.Compass />
              </div>
              <h4>{list.loading ? 'Loading people…' : 'No people found'}</h4>
              <p>
                {list.search
                  ? 'Try a different search term.'
                  : 'Capture profiles on LinkedIn and push them to Spurly first.'}
              </p>
            </div>
          )}
        />
      </div>

      {/* Actions.
          NOTE: no `.push-btn` here — it hard-sets `width: 100%`, so two
          side-by-side buttons each demanded the full row and overflowed the
          panel. Equal widths come from flex instead. */}
      {!showingRun && !runningHeadless && (
        <div className="capture-footer" style={{ display: 'flex', gap: 8, minWidth: 0 }}>
          <button
            className="btn btn-primary"
            onClick={() => requestSend('connection')}
            disabled={selectedPeople.length === 0}
            style={{ flex: '1 1 0', minWidth: 0, padding: '12px 10px' }}
          >
            <I.Plus /> Connect{selectedPeople.length > 0 ? ` ${selectedPeople.length}` : ''}
          </button>
          <button
            className="btn btn-info"
            onClick={() => requestSend('message')}
            disabled={selectedPeople.length === 0}
            style={{ flex: '1 1 0', minWidth: 0, padding: '12px 10px' }}
          >
            <I.Send /> Message{selectedPeople.length > 0 ? ` ${selectedPeople.length}` : ''}
          </button>
        </div>
      )}

      {/* Template prompt — an in-panel sheet, not the 700px-wide modal */}
      {pendingAction && (
        <TemplatePickerSheet
          action={pendingAction}
          recipientCount={
            pendingAction === 'connection'
              ? selectedPeople.filter((p) => p.connectionDegree !== 1).length
              : selectedPeople.length
          }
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
