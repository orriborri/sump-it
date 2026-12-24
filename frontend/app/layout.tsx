import type { ReactNode } from 'react';

import { AppShell } from './shared/AppShell';

export const metadata = { title: 'Sump-it' };
export const viewport = { width: 'device-width', initialScale: 1 };

/** Provide the document shell for every application route. */
export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
