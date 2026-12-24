// Shared look and navigation for every page.
'use client';

import type { ReactNode } from 'react';
import { usePathname } from 'next/navigation';
import { AppBar, Button, createTheme, CssBaseline, ThemeProvider, Toolbar } from '@mui/material';

/** Brown is the only accent; green means done and red means out of range. */
const theme = createTheme({
  palette: {
    primary: { main: '#8B4513' },
    secondary: { main: '#6B4C3A' },
    info: { main: '#6B4C3A' },
    success: { main: '#2E7D32' },
    background: { default: '#FAF6F1' },
  },
});

const PAGES = [
  { href: '/brew', label: 'Brew' },
  { href: '/beans', label: 'Beans' },
  { href: '/sessions', label: 'History' },
];

/** Theme and top navigation. The kitchen board fills the screen without them. */
export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  return (
    <ThemeProvider theme={theme}>
      <CssBaseline />
      {pathname !== '/board' && (
        <AppBar position="static" component="nav" aria-label="Main">
          <Toolbar sx={{ gap: 1 }}>
            {PAGES.map(({ href, label }) => (
              <Button
                key={href}
                href={href}
                color="inherit"
                aria-current={pathname === href ? 'page' : undefined}
                sx={{ minHeight: 48, borderRadius: 0, borderBottom: pathname === href ? 3 : 0 }}
              >
                {label}
              </Button>
            ))}
          </Toolbar>
        </AppBar>
      )}
      {children}
    </ThemeProvider>
  );
}
