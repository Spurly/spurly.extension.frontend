import React, { useState, useMemo } from 'react';
import Checkbox from './Checkbox/Checkbox.jsx';
import SearchBar from './SearchBar/SearchBar.jsx';
import Pagination from './Pagination/Pagination.jsx';

/**
 * Reusable data table.
 *
 * Props:
 *   data            — array of row objects
 *   columns         — [{ key, header, render?, accessor?, width?, minWidth?, align?, cellStyle?, headerStyle? }]
 *   getRowId        — (row) => unique id (defaults to row.id)
 *
 *   selectable      — show a checkbox column (default false)
 *   selectedIds     — Set of selected row ids (controlled)
 *   onToggleRow     — (row) => void
 *   onToggleAllVisible — (visibleRows, allCurrentlySelected) => void
 *
 *   searchKeys      — array of column keys/accessor strings to search across
 *                     (client-side filter; omit when searching server-side)
 *   searchPlaceholder — string
 *   searchValue     — controlled search text (server-side search)
 *   onSearchChange  — (text) => void; when provided, search is NOT filtered locally
 *
 *   toolbarStart    — ReactNode rendered to the LEFT of search (e.g. a filter control)
 *   toolbar         — ReactNode rendered to the right of search (action buttons, etc.)
 *
 *   fixedLayout     — `table-layout: fixed`, so declared column widths are
 *                     respected and long cell text can ellipsis instead of
 *                     stretching the table past its container (needed in the
 *                     narrow side panel)
 *   pagination      — optional server-side paging:
 *                     { currentPage, totalPages, pageSize, onPageChange, onPageSizeChange }
 *   locked          — when true, selection + search + paging are frozen (a send is
 *                     running). Rows stay visible so progress can be watched.
 *   isRowSelectable — (row) => boolean; rows returning false are skipped by the
 *                     select-all checkbox but remain individually clickable
 *                     (used to keep already-contacted people out of a bulk send
 *                     without preventing a deliberate re-send)
 *
 *   emptyState      — ReactNode | ({ totalCount, hasQuery }) => ReactNode
 *   maxHeight       — string for the scroll container
 *   onRowClick      — (row) => void
 *   rowClassName    — string | (row) => string
 */
export default function DataTable({
  data = [],
  columns = [],
  getRowId = (row) => row.id,

  selectable = false,
  selectedIds,
  onToggleRow,
  onToggleAllVisible,

  searchKeys,
  searchPlaceholder = 'Search…',
  searchValue,
  onSearchChange,

  toolbarStart,
  toolbar,

  pagination,
  locked = false,
  isRowSelectable,
  fixedLayout = false,

  emptyState,
  maxHeight,
  onRowClick,
  rowClassName,
}) {
  const [internalQuery, setInternalQuery] = useState('');

  // Controlled (server-side) search when onSearchChange is supplied, otherwise
  // the original uncontrolled client-side filter.
  const isControlledSearch = typeof onSearchChange === 'function';
  const query = isControlledSearch ? (searchValue ?? '') : internalQuery;
  const setQuery = isControlledSearch ? onSearchChange : setInternalQuery;

  const hasSearch =
    isControlledSearch || (Array.isArray(searchKeys) && searchKeys.length > 0);

  const visibleRows = useMemo(() => {
    // Server-side search already returned the right rows — don't filter again.
    if (isControlledSearch) return data;
    if (!Array.isArray(searchKeys) || searchKeys.length === 0) return data;
    if (!query.trim()) return data;
    const q = query.trim().toLowerCase();
    return data.filter((row) =>
      searchKeys
        .map((k) => row[k])
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [data, isControlledSearch, query, searchKeys]);

  const canSelectRow = (row) =>
    typeof isRowSelectable === 'function' ? isRowSelectable(row) : true;

  const selectableRows = useMemo(
    () => visibleRows.filter(canSelectRow),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [visibleRows, isRowSelectable]
  );

  const allVisibleSelected =
    selectable &&
    selectableRows.length > 0 &&
    selectedIds &&
    selectableRows.every((row) => selectedIds.has(getRowId(row)));

  const toggleAll = () => {
    if (locked) return;
    // Only ever hands back the rows that are actually selectable, so callers
    // never have to re-filter (this is what keeps already-contacted people out
    // of a select-all).
    onToggleAllVisible?.(selectableRows, allVisibleSelected);
  };

  const renderEmpty = () => {
    if (typeof emptyState === 'function') {
      return emptyState({
        totalCount: data.length,
        hasQuery: !!query.trim(),
      });
    }
    if (emptyState) return emptyState;
    return (
      <div className="empty" style={{ padding: '40px 20px' }}>
        <h4>No data</h4>
      </div>
    );
  };

  return (
    <div className="data-table" data-locked={locked || undefined}>
      {/* Skipped entirely when there's nothing in it — an empty toolbar still
          renders its own padding/border and reads as a broken blank strip. */}
      {(toolbarStart || hasSearch || toolbar) && (
      <div className="list-toolbar">
        {toolbarStart}
        {hasSearch && (
          <SearchBar
            value={query}
            onChange={locked ? () => {} : setQuery}
            placeholder={searchPlaceholder}
            style={{ flex: 1, ...(locked ? { opacity: 0.5, pointerEvents: 'none' } : null) }}
          />
        )}

        {toolbar}
      </div>
      )}

      {visibleRows.length === 0 ? (
        renderEmpty()
      ) : (
        <div
          className="data-table-scroll"
          style={{
            // With a fixed layout the table always fits its container, so a
            // horizontal scrollbar would only ever be dead chrome.
            overflowX: fixedLayout ? 'hidden' : 'auto',
            overflowY: 'auto',
            ...(maxHeight ? { maxHeight } : null),
          }}
        >
          <table
            className="data-table-table"
            style={fixedLayout ? { tableLayout: 'fixed' } : undefined}
          >
            <thead>
              <tr>
                {selectable && (
                  <th style={{ width: 40, textAlign: 'left' }}>
                    <Checkbox
                      checked={!!allVisibleSelected}
                      onChange={toggleAll}
                      style={locked ? { opacity: 0.4, cursor: 'not-allowed' } : undefined}
                      title={
                        locked
                          ? 'Sending — selection is locked'
                          : 'Select all (skips already-contacted people)'
                      }
                    />
                  </th>
                )}
                {columns.map((col) => (
                  <th
                    key={col.key}
                    style={{
                      width: col.width,
                      minWidth: col.minWidth,
                      textAlign: col.align || 'left',
                      ...col.headerStyle,
                    }}
                  >
                    {col.header}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {visibleRows.map((row, rowIndex) => {
                const id = getRowId(row);
                const isSelected = selectable && selectedIds?.has(id);
                const computedClassName =
                  typeof rowClassName === 'function' ? rowClassName(row) : rowClassName;

                return (
                  <tr
                    key={id ?? rowIndex}
                    data-selected={isSelected}
                    className={computedClassName}
                    onClick={onRowClick && !locked ? () => onRowClick(row) : undefined}
                    style={{ cursor: onRowClick && !locked ? 'pointer' : 'default' }}
                  >
                    {selectable && (
                      <td onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={!!isSelected}
                          onChange={() => {
                            // Only `locked` blocks a click. A row excluded from
                            // select-all can still be picked deliberately —
                            // the guard is a nudge, not a wall.
                            if (locked) return;
                            onToggleRow?.(row);
                          }}
                          style={locked ? { opacity: 0.4, cursor: 'not-allowed' } : undefined}
                          title={
                            locked
                              ? 'Sending — selection is locked'
                              : !canSelectRow(row)
                                ? 'Select-all skips this one, but you can still include it'
                                : undefined
                          }
                        />
                      </td>
                    )}
                    {columns.map((col) => {
                      const value = renderCell(col, row, rowIndex);
                      const cellStyle =
                        typeof col.cellStyle === 'function'
                          ? col.cellStyle(row)
                          : col.cellStyle;
                      return (
                        <td
                          key={col.key}
                          className={col.cellClassName}
                          style={{
                            textAlign: col.align || 'left',
                            ...cellStyle,
                          }}
                        >
                          {value}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Server-side paging. Frozen mid-send so the rows being worked on can't
          slide out from under the progress display. */}
      {pagination && (
        <div style={locked ? { opacity: 0.5, pointerEvents: 'none' } : undefined}>
          <Pagination
            currentPage={pagination.currentPage}
            totalPages={pagination.totalPages}
            pageSize={pagination.pageSize}
            onPageChange={pagination.onPageChange}
            onPageSizeChange={pagination.onPageSizeChange}
          />
        </div>
      )}
    </div>
  );
}

function renderCell(col, row, rowIndex) {
  if (typeof col.render === 'function') return col.render(row, rowIndex);
  if (typeof col.accessor === 'function') return col.accessor(row);
  if (typeof col.accessor === 'string') return row[col.accessor];
  return row[col.key];
}
