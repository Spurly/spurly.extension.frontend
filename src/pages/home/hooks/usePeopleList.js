import { useState, useEffect, useCallback, useRef } from 'react';
import { getPeople } from 'people/gateways/people-api.gateway.js';

/**
 * Server-paginated view of the user's saved People list.
 *
 * Deliberately server-side: the list can run to thousands of rows, so the panel
 * pulls one page at a time (50 by default) rather than loading everything and
 * paging in memory. Search is server-side for the same reason — filtering only
 * the loaded page would quietly hide matches.
 */
export function usePeopleList({ pageSize: initialPageSize = 50 } = {}) {
  const [people, setPeople] = useState([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(initialPageSize);
  const [search, setSearch] = useState('');
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  // Guards against a slow response for an older page/query overwriting a newer
  // one when the user pages quickly.
  const requestRef = useRef(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchPage = useCallback(async (targetPage, size, query) => {
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const res = await getPeople({
        limit: size,
        skip: (targetPage - 1) * size,
        search: query || undefined,
      });
      if (!mountedRef.current || requestId !== requestRef.current) return;

      if (!res?.success) throw new Error(res?.message || 'Could not load people');
      setPeople(res.data?.people || []);
      setTotal(res.data?.pagination?.total ?? 0);
    } catch (err) {
      if (!mountedRef.current || requestId !== requestRef.current) return;
      setError(err.message || 'Could not load people');
      setPeople([]);
      setTotal(0);
    } finally {
      if (mountedRef.current && requestId === requestRef.current) setLoading(false);
    }
  }, []);

  // Debounced so typing in the search box doesn't fire a request per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => fetchPage(page, pageSize, search), search ? 350 : 0);
    return () => clearTimeout(timer);
  }, [page, pageSize, search, fetchPage]);

  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  const goToPage = useCallback(
    (next) => setPage(Math.max(1, Math.min(next, Math.max(1, Math.ceil(total / pageSize))))),
    [total, pageSize],
  );

  const changePageSize = useCallback((size) => {
    setPageSize(size);
    setPage(1);
  }, []);

  const changeSearch = useCallback((value) => {
    setSearch(value);
    setPage(1);
  }, []);

  const refresh = useCallback(
    () => fetchPage(page, pageSize, search),
    [fetchPage, page, pageSize, search],
  );

  return {
    people,
    loading,
    error,
    page,
    pageSize,
    totalPages,
    total,
    search,
    goToPage,
    changePageSize,
    changeSearch,
    refresh,
  };
}
