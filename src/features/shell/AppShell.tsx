import React from 'react';

/** AppShell — Phase 1: application shell with window management and sidebar. */
export function AppShell(): React.ReactElement {
  return (
    <main className="flex h-screen flex-col">
      <header className="border-b border-[var(--color-border)] px-4 py-2">
        <h1 className="text-sm font-semibold">AL-Dafter</h1>
      </header>
      <div className="flex flex-1 overflow-hidden">
        <aside className="w-56 border-r border-[var(--color-border)] p-3" />
        <section className="flex-1 p-4" data-testid="main-view" />
      </div>
    </main>
  );
}
