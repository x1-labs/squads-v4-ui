import { Component, ReactNode, Suspense } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ErrorBoundary } from './ErrorBoundary';
import { useSquadConfig } from '@/hooks/useSquadConfig';

/**
 * Boundary of the page. It starts fresh for another squad or another page
 * without a squad, so an error does not stay after the user has moved on.
 */
export function PageBoundary({ children }: { children: ReactNode }) {
  const [, section] = useLocation().pathname.split('/');
  return <ErrorBoundary key={section}>{children}</ErrorBoundary>;
}

/**
 * Boundary of the navigation, which is outside the page's boundary. Without its
 * own, a crash there unmounts the whole app. It tries again on every navigation,
 * without a `key`, because that would remount the open menus.
 */
export function NavigationBoundary({ children }: { children: ReactNode }) {
  const { pathname } = useLocation();
  return <NavigationErrorBoundary resetKey={pathname}>{children}</NavigationErrorBoundary>;
}

class NavigationErrorBoundary extends Component<
  { resetKey: string; children: ReactNode },
  { hasError: boolean }
> {
  state = { hasError: false };

  static getDerivedStateFromError() {
    return { hasError: true };
  }

  componentDidCatch(error: Error) {
    console.error('Navigation failed to render:', error);
  }

  componentDidUpdate(previous: { resetKey: string }) {
    if (this.state.hasError && previous.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false });
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children;
    return (
      <Suspense fallback={null}>
        <NavigationFallback />
      </Suspense>
    );
  }
}

function NavigationFallback() {
  const { squads, selectSquad } = useSquadConfig();
  const linkClass = 'block rounded-lg px-3 py-2 text-foreground hover:bg-accent';

  return (
    <nav
      aria-label="Squads"
      className="space-y-3 border-b border-border bg-background p-4 text-sm md:fixed md:left-0 md:top-0 md:h-screen md:w-3/12 md:overflow-y-auto md:border-b-0 md:border-r"
    >
      <p className="text-muted-foreground">
        The menu could not be shown for this squad. Choose another one.
      </p>
      <ul className="space-y-1">
        {squads.map((squad) => (
          <li key={squad.address}>
            <Link
              to={`/${squad.address}`}
              onClick={() => selectSquad.mutate(squad.address)}
              className={linkClass}
            >
              {squad.name}
              <span className="block break-all font-mono text-xs text-muted-foreground">
                {squad.address}
              </span>
            </Link>
          </li>
        ))}
        <li>
          <Link to="/" className={linkClass}>
            Enter a squad address
          </Link>
        </li>
        <li>
          <Link to="/settings" className={linkClass}>
            Settings
          </Link>
        </li>
      </ul>
    </nav>
  );
}
