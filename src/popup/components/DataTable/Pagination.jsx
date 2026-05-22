import React from "react";
import * as I from "../../../common/components/Icon.jsx";

/**
 * Pagination footer for DataTable.
 *
 * Props:
 *   currentPage      — current page number (1-indexed)
 *   totalPages       — total number of pages
 *   pageSize         — rows per page (10, 25, 50)
 *   onPageChange     — (pageNum) => void
 *   onPageSizeChange — (newSize) => void
 */
export default function Pagination({
  currentPage,
  totalPages,
  pageSize,
  onPageChange,
  onPageSizeChange,
}) {
  // Defensive check: if no pages or invalid state, don't render anything
  if (!totalPages || totalPages < 1) return null;

  // Clamp currentPage to valid range [1, totalPages]
  const safeCurrentPage = Math.max(1, Math.min(currentPage || 1, totalPages));

  return (
    <div className="pagination-footer">
      <div className="pagination-left">
        <label htmlFor="page-size-select">Rows per page:</label>
        <select
          id="page-size-select"
          className="pagination-select"
          value={pageSize}
          onChange={(e) => onPageSizeChange(Number(e.target.value))}
        >
          <option value={10}>10</option>
          <option value={25}>25</option>
          <option value={50}>50</option>
        </select>
      </div>

      <div className="pagination-center">
        <span className="pagination-info">
          Page {safeCurrentPage} of {totalPages}
        </span>
      </div>

      <div className="pagination-right">
        <button
          className="pagination-btn"
          onClick={() => onPageChange(Math.max(1, safeCurrentPage - 1))}
          disabled={safeCurrentPage === 1}
          title="Previous page"
          aria-label="Previous page"
        >
          <I.ChevLeft />
        </button>
        <button
          className="pagination-btn"
          onClick={() => onPageChange(Math.min(totalPages, safeCurrentPage + 1))}
          disabled={safeCurrentPage === totalPages}
          title="Next page"
          aria-label="Next page"
        >
          <I.ChevRight />
        </button>
      </div>
    </div>
  );
}
