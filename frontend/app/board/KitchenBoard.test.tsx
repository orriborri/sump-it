import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { SessionListItem } from '@/lib/api/types';
import { makeSession } from '@/test/fixtures';

import { KitchenBoard, POLL_MS } from './KitchenBoard';
import BoardPage from './page';

const START = new Date('2026-06-02T08:00:00Z').getTime();
const page = (items: SessionListItem[]) => ({
  data: { items, total: items.length, page: 1, pageSize: 1, hasMore: false },
});
const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START + 65_000);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('KitchenBoard', () => {
  it('shows the open brew with a running clock, until it is finished', async () => {
    const list = vi.fn().mockResolvedValue(page([makeSession({ createdAt: new Date(START).toISOString() })]));
    render(<KitchenBoard client={{ list }} />);
    await settle();
    expect(list).toHaveBeenCalledWith({ inProgress: true, limit: 1 });
    expect(screen.getByRole('heading')).toHaveTextContent('Yirgacheffe · V60');
    expect(screen.getByText('320 g')).toBeInTheDocument();
    expect(screen.getByText('1:05')).toBeInTheDocument();
    await settle(2000);
    expect(screen.getByText('1:07')).toBeInTheDocument();

    list.mockResolvedValue(page([]));
    await settle(POLL_MS);
    expect(screen.getByText('Ready for the next brew')).toBeInTheDocument();
  });

  it('leaves the grind out for pre-ground coffee', async () => {
    const list = vi.fn().mockResolvedValue(page([makeSession({ grinderId: null, grindSetting: null, grinderName: null })]));
    render(<KitchenBoard client={{ list }} />);
    await settle();
    expect(screen.getByText('320 g')).toBeInTheDocument();
    expect(screen.queryByText(/Grind/)).not.toBeInTheDocument();
  });

  it('keeps the last known brew while offline', async () => {
    const list = vi.fn().mockResolvedValueOnce(page([makeSession()])).mockResolvedValueOnce({ error: 'offline' });
    list.mockResolvedValue({ data: undefined });
    render(<KitchenBoard client={{ list }} />);
    await settle(POLL_MS);
    expect(screen.getByText(/Showing the last known brew/)).toBeInTheDocument();
    expect(screen.getByRole('heading')).toHaveTextContent('Yirgacheffe');
    await settle(POLL_MS);
    expect(screen.getByText('Ready for the next brew')).toBeInTheDocument();
  });

  it('is mounted by the page with the real client', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('offline'))));
    render(<BoardPage />);
    await settle();
    expect(screen.getByText(/Can’t reach the brewing service/)).toBeInTheDocument();
  });
});
