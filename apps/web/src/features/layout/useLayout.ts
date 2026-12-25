import { useEffect, useMemo, useState } from 'react';
import { LAYOUT_VERSION, request, type Layout } from '../../api';
import { leavesOf, removeWindow, type TileNode } from '../../components';
import { RETRY_MS, SAVE_MS } from './constants';
import { arrange, createSaver, defaultLayout, isTape, repairLayout } from './helpers';

type Saved = Pick<Layout, 'root' | 'closed'>;

const put = (saved: Saved, keepalive = false) =>
  request('layout', {}, 'PUT', undefined, {
    body: { version: LAYOUT_VERSION, ...saved },
    keepalive,
  });

/**
 * The window layout kept by the service, saved a moment after each change. Until the service has answered, the
 * default is shown and nothing can change it, so the saved layout is never written over. `present` lists the
 * windows the screen has now, in its order; the layout also keeps the places of the others.
 */
export function useLayout(present: string[]) {
  /** Undefined until the service answers, null for the default. */
  const [saved, setSaved] = useState<Saved | null | undefined>(undefined);
  const [isFailed, setFailed] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saver] = useState(() =>
    createSaver<Saved>(
      (next, keepalive) =>
        put(next, keepalive).then(
          () => setSaveError(null),
          (error: Error) => setSaveError(error.message),
        ),
      SAVE_MS,
    ),
  );

  useEffect(() => {
    let isActive = true;
    let timer: ReturnType<typeof setTimeout>;
    const load = () =>
      request<Layout | null>('layout')
        .then((layout) => {
          if (!isActive) return;
          setFailed(false);
          setSaved(repairLayout(layout));
        })
        .catch(() => {
          if (!isActive) return;
          setFailed(true);
          timer = setTimeout(load, RETRY_MS);
        });
    void load();
    return () => {
      isActive = false;
      clearTimeout(timer);
    };
  }, []);

  useEffect(() => {
    const onHide = () => saver.flush(true);
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      saver.flush(true);
    };
  }, [saver]);

  const key = present.join('\n');
  const closed = saved?.closed ?? [];
  const root = useMemo(() => {
    const windows = key.split('\n');
    const placed = saved ? saved.root : defaultLayout(windows.filter(isTape));
    return arrange(placed, saved?.closed ?? [], windows);
  }, [saved, key]);
  const isReady = saved !== undefined;
  const save = (next: Saved) => {
    if (saver.change(next, isReady)) setSaved(next);
  };
  const shown = leavesOf(root).filter((id) => present.includes(id));
  return {
    isReady,
    /** The service could not be asked; it is asked again. */
    isFailed,
    saveError,
    root,
    isOpen: (id: string) => shown.includes(id),
    change: (next: TileNode | null) => save({ root: next, closed }),
    close: (id: string) => save({ root: removeWindow(root, id), closed: [...closed, id] }),
    /** The window takes its default place. */
    open: (id: string) => {
      const rest = closed.filter((other) => other !== id);
      save({ root: arrange(root, rest, present), closed: rest });
    },
    reset: () => save({ root: defaultLayout(present.filter(isTape)), closed: [] }),
  };
}
