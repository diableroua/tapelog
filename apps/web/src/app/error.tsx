'use client';

import { Failure } from '../components';

/** The whole page could not be drawn. By the button only: a new start of everything asks the service for everything. */
export default function PageError({ retry }: { retry: () => void }) {
  return <Failure text="The terminal could not be shown" onRetry={retry} retryMs={null} />;
}
