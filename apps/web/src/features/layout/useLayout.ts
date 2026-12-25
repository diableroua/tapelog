import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { LAYOUT_VERSION, request, type Layout } from '../../api';
import { leavesOf, removeWindow, type TileNode } from '../../components';
import { SAVE_MS } from './constants';
import { arrange, createSaver, defaultLayout, isTape, repairLayout } from './helpers';
import { layoutQuery } from './queries';

/**
 * The window layout kept by the service, saved a moment after each change. `present` lists the windows the screen has
 * now, in its order; the layout also keeps the places of the others.
 *
 * The page may arrive with the layout already in it. It is shown at once, but nothing can change it until the service
 * has answered this page: on a reload the server draws the new page before the old one has sent its last change, so
 * the layout in the page can be the one before it, and a change would write that over the saved one.
 */
export function useLayout(present: string[]) {
  const client = useQueryClient();
  const {
    data: layout,
    isFetchedAfterMount: isReady,
    failureReason,
  } = useQuery({ ...layoutQuery, refetchOnMount: 'always' });
  const [saveError, setSaveError] = useState<string | null>(null);
  const { mutate } = useMutation({
    mutationFn: ({ next, keepalive }: { next: Layout; keepalive: boolean }) =>
      request('layout', {}, 'PUT', undefined, { body: next, keepalive }),
    onSuccess: () => setSaveError(null),
    onError: ({ message }) => setSaveError(message),
  });
  const [saver] = useState(() =>
    createSaver<Layout>((next, keepalive) => mutate({ next, keepalive }), SAVE_MS),
  );

  useEffect(() => {
    const onHide = () => saver.flush(true);
    window.addEventListener('pagehide', onHide);
    return () => {
      window.removeEventListener('pagehide', onHide);
      saver.flush(true);
    };
  }, [saver]);

  const saved = useMemo(() => repairLayout(layout ?? null), [layout]);
  const key = present.join('\n');
  const closed = saved?.closed ?? [];
  const root = useMemo(() => {
    const windows = key.split('\n');
    const placed = saved ? saved.root : defaultLayout(windows.filter(isTape));
    return arrange(placed, saved?.closed ?? [], windows);
  }, [saved, key]);
  const save = (changed: Pick<Layout, 'root' | 'closed'>) => {
    const next: Layout = { version: LAYOUT_VERSION, ...changed };
    if (saver.change(next, isReady)) client.setQueryData(layoutQuery.queryKey, next);
  };
  const shown = leavesOf(root).filter((id) => present.includes(id));
  return {
    isReady,
    /** The service could not be asked; it is asked again. */
    isFailed: !isReady && failureReason !== null,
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
