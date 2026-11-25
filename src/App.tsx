import React from 'react';
import { ThemeProvider } from '@/features/theme';
import { AppShell } from '@/features/shell/AppShell';

export default function App(): React.ReactElement {
  return (
    <ThemeProvider>
      <AppShell />
    </ThemeProvider>
  );
}
