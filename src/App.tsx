import React from 'react';
import { I18nProvider } from '@/features/i18n';
import { ThemeProvider } from '@/features/theme';
import { AppShell } from '@/features/shell/AppShell';

export default function App(): React.ReactElement {
  return (
    <ThemeProvider>
      <I18nProvider>
        <AppShell />
      </I18nProvider>
    </ThemeProvider>
  );
}
