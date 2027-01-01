import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { SessionListItem } from '@/lib/api/types';
import { brewAgainHref } from '@/lib/brew/recipe';
import { saveHousehold } from '@/lib/household/names';
import { PAGE_SIZE } from '@/lib/sessions/history';
import { makeBean, makeGrinder, makeSession } from '@/test/fixtures';

import { SessionHistory, type SessionHistoryClient } from './SessionHistory';

function page<T>(items: T[], total = items.length) {
  return { data: { items, total, page: 1, pageSize: PAGE_SIZE, hasMore: false } };
}

const brew = makeSession({
  createdAt: new Date(2026, 11, 22, 7, 10).toISOString(),
  grindSetting: 24,
  waterTempCelsius: 94,
  brewTimeSeconds: 185,
  rating: 8.5,
  tastingNotes: 'Jasmine',
  feedback: 'A bit fast',
  suggestions: 'Grind finer',
  brewedBy: 'Sam',
});

let list: ReturnType<typeof vi.fn<SessionHistoryClient['sessions']['list']>>;
let recordResult: ReturnType<typeof vi.fn<SessionHistoryClient['sessions']['recordResult']>>;
let listBeans: ReturnType<typeof vi.fn<SessionHistoryClient['beans']['list']>>;
let user: ReturnType<typeof userEvent.setup>;

const press = (name: string | RegExp) => user.click(screen.getByRole('button', { name }));
const lastParams = () => list.mock.calls.at(-1)?.[0];

async function open() {
  render(<SessionHistory client={{ beans: { list: listBeans }, sessions: { list, recordResult } }} />);
  await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
}

beforeEach(() => {
  window.localStorage.clear();
  user = userEvent.setup();
  list = vi.fn(async () => page([brew]));
  recordResult = vi.fn(async () => ({ data: brew }));
  listBeans = vi.fn(async () => page([makeBean(), makeBean({ id: 'bean-2', name: 'Huila' })]));
});

describe('a history card', () => {
  it('says when, what, how it was made and how it turned out', async () => {
    await open();
    const card = within(screen.getByRole('article'));
    expect(card.getByText('Tue 22 Dec, 07:10 · brewed by Sam')).toBeInTheDocument();
    expect(card.getByRole('heading', { name: 'Yirgacheffe' })).toBeInTheDocument();
    expect(card.getByText('V60 · Comandante C40, grind 24 · 94 °C · 3:05')).toBeInTheDocument();
    expect(card.getByText('8.5 / 10')).toBeInTheDocument();
    expect(card.getByText('Taste: Jasmine')).toBeInTheDocument();
    expect(card.getByText('Feedback: A bit fast')).toBeInTheDocument();
    expect(card.getByText('Next time: Grind finer')).toBeInTheDocument();
    expect(card.getByRole('link', { name: 'Brew again (20 g)' })).toHaveAttribute('href', brewAgainHref(brew));
  });

  it('leaves out what was not recorded', async () => {
    list.mockResolvedValue(page([makeSession()]));
    await open();
    expect(screen.getByText('V60 · Comandante C40, grind 20')).toBeInTheDocument();
    expect(screen.getByText('Unrated')).toBeInTheDocument();
    expect(screen.queryByText(/brewed by|Taste/)).not.toBeInTheDocument();
  });

  it('says when the coffee was pre-ground, and draws no grind chart for it', async () => {
    list.mockResolvedValue(page([makeSession({ grinderId: null, grindSetting: null, grinderName: null })]));
    await open();
    expect(screen.getByText('V60 · pre-ground')).toBeInTheDocument();
    await press('Yirgacheffe');
    await waitFor(() => expect(screen.queryByText(/Rate at least/)).not.toBeInTheDocument());
  });

  it('sends an open brew back to the brew page', async () => {
    list.mockResolvedValue(page([makeSession({ inProgress: true })]));
    await open();
    expect(screen.getByRole('link', { name: 'Finish this brew' })).toHaveAttribute('href', '/brew');
    expect(screen.queryByRole('button', { name: 'Rate' })).not.toBeInTheDocument();
  });
});

describe('rating later', () => {
  it('saves a tap and keeps the rest of the result', async () => {
    list.mockResolvedValue(page([{ ...brew, rating: null }, makeSession({ id: 'other', rating: 3 })]));
    await open();
    await press('Rate');
    await press('Rating 7');
    expect(recordResult).toHaveBeenCalledWith('session-1', {
      waterTempCelsius: 94,
      brewTimeSeconds: 185,
      rating: 7,
      secondRating: null,
      tastingNotes: 'Jasmine',
      feedback: 'A bit fast',
      suggestions: 'Grind finer',
    });
    expect(await screen.findByText('7.0 / 10')).toBeInTheDocument();
    expect(screen.getByText('3.0 / 10')).toBeInTheDocument();
    await press('Rating 7');
    expect(await screen.findByText('Unrated')).toBeInTheDocument();
    await press('Done');
    expect(screen.queryByRole('group', { name: 'Rating' })).not.toBeInTheDocument();
  });

  it('rates for each of two people', async () => {
    saveHousehold(['Sam', 'Alex']);
    list.mockResolvedValue(page([{ ...brew, secondRating: 6 }]));
    await open();
    expect(screen.getByText('Sam 8.5 / 10')).toBeInTheDocument();
    await press('Change rating');
    await press('Alex 7');
    expect(await screen.findByText('Alex 7.0 / 10')).toBeInTheDocument();
    await press('Alex 7');
    expect(await screen.findByText('Alex Unrated')).toBeInTheDocument();
  });

  it('shows why a rating was not saved', async () => {
    recordResult.mockResolvedValue({ error: 'offline' });
    await open();
    await press('Change rating');
    await press('Rating 2');
    expect(await screen.findByText('offline')).toBeInTheDocument();
    expect(screen.getByText('8.5 / 10')).toBeInTheDocument();
  });
});

describe('finding a brew', () => {
  it('narrows by period', async () => {
    await open();
    await press('Today');
    await waitFor(() => expect(lastParams()?.brewedFrom).toBeDefined());
    expect(screen.getByRole('button', { name: 'Today' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('keeps the other filters behind a button that counts them', async () => {
    await open();
    expect(screen.queryByLabelText('Search')).not.toBeInTheDocument();
    await press('Filters');
    await user.type(screen.getByLabelText('Search'), 'berry');
    await user.type(screen.getByLabelText('Bean Origin'), 'Ethiopia');
    await user.type(screen.getByLabelText('Roast Date From'), '2026-01-01');
    await user.type(screen.getByLabelText('Roast Date To'), '2026-02-01');
    await user.type(screen.getByLabelText('Minimum Rating'), '7');
    await user.click(screen.getByLabelText('Grinder Type'));
    await user.click(await screen.findByRole('option', { name: 'Flat Burr' }));
    await user.click(screen.getByLabelText('Brewing Method'));
    await user.click(await screen.findByRole('option', { name: 'Espresso' }));
    await waitFor(() =>
      expect(lastParams()).toMatchObject({
        q: 'berry',
        beanOrigin: 'Ethiopia',
        roastDateFrom: '2026-01-01',
        roastDateTo: '2026-02-01',
        ratingMin: 7,
        grinderType: 'BurrFlat',
        brewingMethod: 'Espresso',
        offset: 0,
      })
    );
    expect(screen.getByRole('button', { name: 'Filters (7)' })).toBeInTheDocument();
    await press('Clear Filters');
    await waitFor(() => expect(lastParams()).toEqual({ limit: PAGE_SIZE, offset: 0 }));
  });

  it('pages forward and back', async () => {
    list.mockResolvedValue(page([brew], PAGE_SIZE + 1));
    await open();
    expect(screen.getByRole('button', { name: 'Previous' })).toBeDisabled();
    await press('Next');
    await waitFor(() => expect(lastParams()?.offset).toBe(PAGE_SIZE));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled());
    await press('Previous');
    await waitFor(() => expect(lastParams()?.offset).toBe(0));
  });

  it('ignores a slow answer to an earlier question', async () => {
    await open();
    let answer: (value: ReturnType<typeof page<SessionListItem>>) => void = () => undefined;
    list.mockImplementationOnce(() => new Promise((resolve) => (answer = resolve)));
    await press('Today');
    list.mockResolvedValue(page([makeSession({ id: 'new', beanName: 'Newest' })]));
    await press('All');
    expect(await screen.findByRole('heading', { name: 'Newest' })).toBeInTheDocument();
    await act(async () => answer(page([brew])));
    expect(screen.getByRole('heading', { name: 'Newest' })).toBeInTheDocument();
  });
});

describe('with nothing to show', () => {
  it('points a new user at the brew page', async () => {
    list.mockResolvedValue({ data: undefined });
    listBeans.mockResolvedValue({ data: undefined });
    await open();
    expect(screen.getByRole('link', { name: 'Start your first one' })).toHaveAttribute('href', '/brew');
  });

  it('blames the filters only when there are some', async () => {
    list.mockResolvedValue(page<SessionListItem>([]));
    await open();
    await press('Older');
    expect(await screen.findByText('No brews match these filters.')).toBeInTheDocument();
  });

  it('shows a load error instead of an empty state', async () => {
    list.mockResolvedValue({ error: 'boom' });
    await open();
    expect(screen.getByText('boom')).toBeInTheDocument();
    expect(screen.queryByText(/No brews/)).not.toBeInTheDocument();
  });
});

describe('a brew that tasted wrong', () => {
  it('adds a hint to the note for next time and keeps the rest', async () => {
    await open();
    await press('Change rating');
    await press('Too bitter');
    await press('Grind one click coarser');
    const suggestions = 'Grind finer\nGrind one click coarser';
    expect(recordResult).toHaveBeenCalledWith(brew.id, expect.objectContaining({ suggestions, rating: 8.5 }));
    expect(screen.getByRole('button', { name: 'Noted: Grind one click coarser' })).toBeDisabled();
  });
});

describe('the grind chart', () => {
  const rated = (id: string, grindSetting: number, rating: number, grinderName = 'Comandante C40') =>
    makeSession({ id, grindSetting, rating, grinderName });

  it('shows the best grind for a bean, per grinder', async () => {
    list.mockResolvedValue(
      page([
        rated('a', 22, 7.5),
        rated('b', 24, 8.5),
        rated('c', 27, 6),
        rated('d', 14, 7, makeGrinder().brand),
        rated('e', 15, 9, makeGrinder().brand),
        rated('f', 16, 8, makeGrinder().brand),
      ])
    );
    await open();
    await press('Yirgacheffe');
    expect(await screen.findByText('Best so far: grind 24, rated 8.5')).toBeInTheDocument();
    expect(screen.getByRole('img')).toHaveAccessibleName('grind 22: 7.5, grind 24: 8.5, grind 27: 6.0');
    await press('Comandante, V60');
    expect(screen.getByText('Best so far: grind 15, rated 9.0')).toBeInTheDocument();
    await press('Yirgacheffe');
    await waitFor(() => expect(screen.queryByText(/Best so far/)).not.toBeInTheDocument());
  });

  it('asks for more brews first', async () => {
    list.mockResolvedValue({ data: undefined });
    await open();
    await press('Yirgacheffe');
    expect(await screen.findByText(/Rate at least 3 brews/)).toBeInTheDocument();
  });

  it('ignores a slow answer for another bean', async () => {
    await open();
    const answers: ((value: ReturnType<typeof page<SessionListItem>>) => void)[] = [];
    list.mockImplementation((params) =>
      params?.limit === 100 ? new Promise((resolve) => answers.push(resolve)) : Promise.resolve(page([brew]))
    );
    await press('Yirgacheffe');
    await press('Huila');
    await act(async () => answers[1](page([])));
    await act(async () => answers[0](page([rated('a', 22, 7), rated('b', 23, 8), rated('c', 24, 9)])));
    expect(screen.queryByText(/Best so far/)).not.toBeInTheDocument();
  });
});
