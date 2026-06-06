import React, { useState, useMemo } from 'react';
import Checkbox from './Checkbox/Checkbox.jsx';
import SearchBar from './SearchBar/SearchBar.jsx';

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
 *   searchPlaceholder — string
 *
 *   toolbar         — ReactNode rendered to the right of search (action buttons, etc.)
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

  toolbar,

  emptyState,
  maxHeight,
  onRowClick,
  rowClassName,
}) {
  const [query, setQuery] = useState('');

  const hasSearch = Array.isArray(searchKeys) && searchKeys.length > 0;

  const visibleRows = useMemo(() => {
    if (!hasSearch || !query.trim()) return data;
    const q = query.trim().toLowerCase();
    return data.filter((row) =>
      searchKeys
        .map((k) => row[k])
        .filter(Boolean)
        .some((v) => String(v).toLowerCase().includes(q))
    );
  }, [data, hasSearch, query, searchKeys]);

  const allVisibleSelected =
    selectable &&
    visibleRows.length > 0 &&
    selectedIds &&
    visibleRows.every((row) => selectedIds.has(getRowId(row)));

  const toggleAll = () => {
    onToggleAllVisible?.(visibleRows, allVisibleSelected);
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
    <div className="data-table">
      <div className="list-toolbar">
        {hasSearch && (
          <SearchBar
            value={query}
            onChange={setQuery}
            placeholder={searchPlaceholder}
            style={{ flex: 1 }}
          />
        )}

        {toolbar}
      </div>

      {visibleRows.length === 0 ? (
        renderEmpty()
      ) : (
        <div
          className="data-table-scroll"
          style={{ overflowX: 'auto', overflowY: 'auto', ...(maxHeight ? { maxHeight } : null) }}
        >
          <table className="data-table-table">
            <thead>
              <tr>
                {selectable && (
                  <th style={{ width: 40, textAlign: 'left' }}>
                    <Checkbox checked={!!allVisibleSelected} onChange={toggleAll} />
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
                    onClick={onRowClick ? () => onRowClick(row) : undefined}
                    style={{ cursor: onRowClick ? 'pointer' : 'default' }}
                  >
                    {selectable && (
                      <td onClick={(e) => e.stopPropagation()}>
                        <Checkbox
                          checked={!!isSelected}
                          onChange={() => onToggleRow?.(row)}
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
    </div>
  );
}

function renderCell(col, row, rowIndex) {
  if (typeof col.render === 'function') return col.render(row, rowIndex);
  if (typeof col.accessor === 'function') return col.accessor(row);
  if (typeof col.accessor === 'string') return row[col.accessor];
  return row[col.key];
}
