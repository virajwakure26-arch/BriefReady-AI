import { Component, type ErrorInfo, type ReactNode } from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
}

interface ErrorBoundaryState {
  hasError: boolean;
}

/**
 * Top-level React Error Boundary preventing blank-screen crashes while never
 * exposing internal stack traces or component internals in the UI.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false };

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('[ErrorBoundary]', error.name, info.componentStack?.slice(0, 300));
  }

  handleReload = (): void => {
    this.setState({ hasError: false });
    window.location.reload();
  };

  handleReset = (): void => {
    this.setState({ hasError: false });
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-screen items-center justify-center bg-[var(--color-ivory)] p-6">
        <div
          role="alert"
          className="w-full max-w-md rounded-xl border border-[var(--color-hairline-strong)] bg-[var(--color-ivory-bright)] p-6 shadow-sm"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--color-missing-tint)] text-rose-800">
            <AlertTriangle className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-lg font-semibold text-[var(--color-ink)]">
            Something went wrong displaying this screen
          </h1>
          <p className="mt-2 text-xs leading-relaxed text-[var(--color-ink-muted)]">
            Your saved briefs and audit history remain safe on the server. Try retrying the view or refreshing the page.
          </p>
          <div className="mt-5 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={this.handleReset}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-hairline-strong)] bg-white px-3.5 py-2 text-xs font-semibold text-[var(--color-ink)] hover:bg-[var(--color-ivory-muted)]"
            >
              Try again
            </button>
            <button
              type="button"
              onClick={this.handleReload}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-accent)] px-3.5 py-2 text-xs font-semibold text-white hover:bg-[var(--color-accent-hover)]"
            >
              <RotateCcw className="h-3.5 w-3.5" /> Reload BriefReady
            </button>
          </div>
        </div>
      </div>
    );
  }
}
