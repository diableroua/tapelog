import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App, Providers } from './app';
import { ErrorBoundary } from './components';
import './styles/base.css';

createRoot(document.body).render(
  <StrictMode>
    {/* By the button only: a new start of everything asks the service for everything. */}
    <ErrorBoundary text="The terminal could not be shown" retryMs={null}>
      <Providers>
        <App />
      </Providers>
    </ErrorBoundary>
  </StrictMode>,
);
