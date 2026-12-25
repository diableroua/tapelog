import { Component, type ReactNode } from 'react';
import { Failure } from '../Failure';

interface Props {
  /** Says what could not be drawn. */
  text: string;
  /** Draws the children again by itself this long after each failure, null for the button only. */
  retryMs: number | null;
  children: ReactNode;
}

interface State {
  isFailed: boolean;
  attempt: number;
}

/**
 * Keeps an error thrown while drawing its children from taking the rest of the page with them. React writes the error
 * to the console. A class, as React has no hook for this.
 */
export class ErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { isFailed: false, attempt: 0 };
  }

  static getDerivedStateFromError(): Partial<State> {
    return { isFailed: true };
  }

  retry = () => this.setState(({ attempt }) => ({ isFailed: false, attempt: attempt + 1 }));

  override render() {
    const { text, retryMs, children } = this.props;
    const { isFailed, attempt } = this.state;
    if (!isFailed) return children;
    // A key per attempt: each failure waits anew.
    return <Failure key={attempt} text={text} onRetry={this.retry} retryMs={retryMs} />;
  }
}
