import { Component } from 'react';

// Without this, any error while a page loads or renders leaves a blank white screen.
export default class ErrorBoundary extends Component {
  state = { error: null };
  static getDerivedStateFromError(error) { return { error }; }
  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const msg = String(error?.message || error);
    const loadFail = /dynamically imported module|Failed to fetch|Cannot find module|Failed to resolve|Outdated Optimize/i.test(msg);
    return (
      <div role="alert" className="mx-auto mt-16 max-w-xl rounded-ui border border-line bg-surface p-6">
        <h1 className="font-display text-xl font-semibold">Something went wrong</h1>
        <p className="mt-2 break-words text-sm text-muted">{msg}</p>
        {loadFail && (
          <p className="mt-3 text-sm">
            A page file or package could not be loaded. Stop the dev server, run <code>npm install</code>, then start it again with <code>npm run dev -- --force</code> and hard-refresh the browser (Ctrl+Shift+R).
          </p>
        )}
        <div className="mt-4 flex gap-2">
          <button type="button" className="rounded-ui bg-brand px-3 py-1.5 text-sm font-medium text-brand-fg" onClick={() => { window.location.href = '/'; }}>Go to home</button>
          <button type="button" className="rounded-ui border border-line px-3 py-1.5 text-sm" onClick={() => window.location.reload()}>Reload</button>
        </div>
      </div>
    );
  }
}
