import { useState } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { emptyBrewForm, type BrewFormData } from '@/lib/brew/recipe';
import { makeMethods } from '@/test/fixtures';

import { BrewFeedback } from './BrewFeedback';

const START = new Date('2026-06-02T08:00:00Z').getTime();
let form: BrewFormData;

function Harness({ household = [] as string[], limits = false }) {
  const [data, setData] = useState<BrewFormData>(emptyBrewForm());
  const [startedAt, setStartedAt] = useState(START);
  form = data;
  return (
    <BrewFeedback
      formData={data}
      updateFormData={(updates) => setData((current) => ({ ...current, ...updates }))}
      startedAt={startedAt}
      onRestart={() => setStartedAt(Date.now())}
      limits={limits ? makeMethods()[0] : undefined}
      household={household}
    />
  );
}

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const wait = (seconds: number) => act(() => vi.advanceTimersByTime(seconds * 1000));

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
});
afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(navigator, 'wakeLock');
});

describe('timing the pour', () => {
  it('runs from the start of the brew and records the time on Stop', () => {
    render(<Harness limits />);
    wait(60);
    expect(screen.getByRole('timer')).toHaveTextContent('1:00');
    expect(screen.getByText('too low: 2:00 to 6:00')).toBeInTheDocument();
    wait(125);
    press('Stop');
    expect(form.brewTimeSeconds).toBe(185);
    wait(60);
    expect(screen.getByRole('timer')).toHaveTextContent('3:05');
  });

  it('starts over on Restart', () => {
    render(<Harness />);
    wait(30);
    press('Stop');
    press('Restart');
    expect(form.brewTimeSeconds).toBeUndefined();
    wait(10);
    expect(screen.getByRole('timer')).toHaveTextContent('0:10');
  });

  it('accepts a typed time instead', () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText('Brew time in seconds'), { target: { value: '170' } });
    expect(screen.getByRole('timer')).toHaveTextContent('2:50');
  });

  it('keeps the screen on only while the clock runs', async () => {
    const release = vi.fn();
    const request = vi.fn().mockResolvedValue({ release });
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    render(<Harness />);
    expect(request).toHaveBeenCalledWith('screen');
    press('Stop');
    await act(async () => undefined);
    expect(release).toHaveBeenCalledTimes(1);
  });

  it('carries on when the screen lock is refused', async () => {
    const request = vi.fn().mockRejectedValue(new Error('low battery'));
    Object.defineProperty(navigator, 'wakeLock', { value: { request }, configurable: true });
    render(<Harness />);
    press('Stop');
    await act(async () => undefined);
    expect(form.brewTimeSeconds).toBe(0);
  });
});

describe('rating', () => {
  it('sets, halves and clears a rating with taps', () => {
    render(<Harness />);
    expect(screen.getByRole('button', { name: 'Rating add half a point' })).toBeDisabled();
    press('Rating 8');
    press('Rating add half a point');
    expect(form.rating).toBe(8.5);
    expect(screen.getByText('Rating: 8.5 / 10')).toBeInTheDocument();
    press('Rating add half a point');
    expect(form.rating).toBe(8);
    press('Rating 8');
    expect(form.rating).toBeUndefined();
    press('Rating 10');
    expect(screen.getByRole('button', { name: 'Rating add half a point' })).toBeDisabled();
  });

  it('gives each of two people their own rating', () => {
    render(<Harness household={['Sam', 'Alex']} />);
    press('Sam 8');
    press('Alex 6');
    expect(form).toMatchObject({ rating: 8, secondRating: 6 });
  });

  it('hints at what to change and notes the chosen hint', () => {
    render(<Harness />);
    press('Too bitter');
    press('Too sour');
    expect(screen.queryByText('Brew a little shorter')).not.toBeInTheDocument();
    press('Use hotter water');
    press('Brew a little longer');
    expect(form.suggestions).toBe('Use hotter water\nBrew a little longer');
    expect(screen.getByRole('button', { name: 'Noted: Use hotter water' })).toBeDisabled();
    press('Too sour');
    expect(screen.queryByText('Noted: Use hotter water')).not.toBeInTheDocument();
  });

  it('records the notes', () => {
    render(<Harness />);
    fireEvent.change(screen.getByLabelText('Tasting notes'), { target: { value: 'Jasmine' } });
    fireEvent.change(screen.getByLabelText('What to try next time'), { target: { value: 'Finer' } });
    expect(form).toMatchObject({ tastingNotes: 'Jasmine', suggestions: 'Finer' });
  });
});
