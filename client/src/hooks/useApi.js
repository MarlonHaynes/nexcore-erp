import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api';

/**
 * Loads GET /api{path} and returns { data, error, loading, reload }.
 *
 * - `reload()` refetches after a mutation (create, ship, pay…).
 * - While refetching, the previous data stays on screen instead of flashing a
 *   spinner ("stale-while-revalidate").
 * - If the component unmounts or `path` changes before the response arrives,
 *   the stale response is ignored, so it can't overwrite newer data.
 */
export function useApi(path) {
  const [state, setState] = useState({ data: null, error: null, path: null });
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!path) return;
    let ignore = false;
    api.get(path)
      .then((res) => { if (!ignore) setState({ data: res.data, error: null, path }); })
      .catch((error) => { if (!ignore) setState((s) => ({ ...s, error, path })); });
    return () => { ignore = true; };
  }, [path, version]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);
  // Loading = nothing has arrived yet for the current path.
  const loading = state.path !== path;
  return { data: loading ? null : state.data, error: state.error, loading, reload };
}
