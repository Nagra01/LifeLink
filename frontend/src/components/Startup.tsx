import { Component, type ReactNode } from 'react';
import { Droplet, LoaderCircle, RefreshCw } from 'lucide-react';

interface Props {
  error: string;
  retry: () => void;
}

export function Startup({ error, retry }: Props) {
  return (
    <main className="glass-app grid min-h-[100dvh] place-items-center px-5" data-glass="true">
      <section className="w-full max-w-sm rounded-xl bg-white dark:bg-slate-900 p-6 text-center">
        <div className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-red-600 text-white">
          <Droplet className="fill-current" />
        </div>
        <h1 className="mt-3 text-xl font-bold tracking-tight">LifeLink</h1>
        {error ? (
          <>
            <p role="alert" className="my-4 text-sm leading-relaxed">{error}</p>
            <button onClick={retry} className="inline-flex items-center gap-2 rounded-full bg-red-600 px-5 py-2 text-sm font-semibold text-white">
              <RefreshCw size={16} /> Retry
            </button>
          </>
        ) : (
          <p role="status" className="mt-3 flex items-center justify-center gap-2 text-sm">
            <LoaderCircle className="animate-spin" size={16} /> Loading the Jammu road network…
          </p>
        )}
      </section>
    </main>
  );
}

export class AppBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (this.state.failed) {
      return <Startup error="LifeLink could not display this screen. Reload to start a new session."
        retry={() => window.location.reload()} />;
    }
    return this.props.children;
  }
}
