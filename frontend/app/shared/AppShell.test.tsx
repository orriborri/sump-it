import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { AppShell } from './AppShell';

const pathname = vi.hoisted(() => vi.fn());
vi.mock('next/navigation', () => ({ usePathname: pathname }));

describe('AppShell', () => {
  it('links the main pages and marks the current one', () => {
    pathname.mockReturnValue('/beans');
    render(<AppShell>Page</AppShell>);
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([
      '/brew',
      '/beans',
      '/sessions',
    ]);
    expect(screen.getByRole('link', { name: 'Beans' })).toHaveAttribute('aria-current', 'page');
  });

  it('gives the kitchen board the whole screen', () => {
    pathname.mockReturnValue('/board');
    render(<AppShell>Board</AppShell>);
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    expect(screen.getByText('Board')).toBeInTheDocument();
  });
});
