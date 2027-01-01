import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { emptyBrewForm, recipeOf, type BrewFormData } from '@/lib/brew/recipe';
import { makeGrinder, makeMethods, makeSession } from '@/test/fixtures';

import { BrewingParameters } from './BrewingParameters';

const [v60] = makeMethods();

/** Holds the form like the workflow does, so typing behaves as it would there. */
function Harness({
  initial = {},
  ...props
}: { initial?: Partial<BrewFormData> } & Partial<Parameters<typeof BrewingParameters>[0]>) {
  const [form, setForm] = useState<BrewFormData>({ ...emptyBrewForm(), ...initial });
  return (
    <BrewingParameters
      formData={form}
      updateFormData={(updates) => setForm((current) => ({ ...current, ...updates }))}
      {...props}
    />
  );
}

describe('BrewingParameters', () => {
  it('works without limits, a grinder or a last brew', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    expect(screen.getByTestId('coffee-ratio')).toHaveTextContent('1:16.0');
    await user.clear(screen.getByLabelText('Coffee'));
    expect(screen.getByTestId('coffee-ratio')).toHaveTextContent('1:--');
    await user.click(screen.getByLabelText('Grind setting'));
    await user.tab();
    expect(screen.getByLabelText('Grind setting')).toHaveValue(20);
  });

  it('keeps the chosen ratio when the dose is nudged', async () => {
    const user = userEvent.setup();
    render(<Harness limits={v60} />);
    await user.click(screen.getByRole('button', { name: '1:15' }));
    expect(screen.getByLabelText('Water')).toHaveValue(300);
    expect(screen.getByRole('button', { name: '1:15' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(screen.getByRole('button', { name: 'Less coffee' }));
    expect(screen.getByLabelText('Water')).toHaveValue(285);
    await user.click(screen.getByRole('button', { name: 'More coffee' }));
    expect(screen.getByLabelText('Water')).toHaveValue(300);
  });

  it('shows each value against the limits of the method', async () => {
    const user = userEvent.setup();
    render(<Harness limits={v60} />);
    expect(screen.getByText('10 g to 60 g')).toBeInTheDocument();
    const water = screen.getByLabelText('Water');
    await user.clear(water);
    await user.type(water, '2000');
    expect(screen.getByText('too high: 140 g to 1080 g')).toBeInTheDocument();
    expect(screen.getByText('too high: 1:14 to 1:18')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Water temperature'), '50');
    expect(screen.getByText('too low: 88 °C to 100 °C')).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Coffee'));
    expect(screen.queryByText(/1:14 to 1:18/)).not.toBeInTheDocument();
  });

  it('lets a grind be typed in full, then keeps it on the grinder', async () => {
    const user = userEvent.setup();
    render(<Harness selectedGrinder={makeGrinder({ minSetting: 5, maxSetting: 30 })} />);
    const grind = screen.getByLabelText('Grind setting');
    expect(grind).toHaveAccessibleDescription('Comandante C40 goes 5-30');
    await user.clear(grind);
    await user.type(grind, '12');
    await user.tab();
    expect(grind).toHaveValue(12);
    await user.clear(grind);
    await user.type(grind, '99');
    await user.tab();
    expect(grind).toHaveValue(30);
  });

  it('steps through the clicks of the grinder', async () => {
    const user = userEvent.setup();
    const grinder = makeGrinder({ minSetting: 1, maxSetting: 11, clicksPerNumber: 3 });
    render(<Harness initial={{ grindSetting: 4.1 }} selectedGrinder={grinder} />);
    const grind = screen.getByLabelText('Grind setting');
    await user.click(screen.getByRole('button', { name: 'More grind setting' }));
    expect(grind).toHaveValue(4.2);
    await user.click(screen.getByRole('button', { name: 'More grind setting' }));
    expect(grind).toHaveValue(5);
  });

  it('repeats the note from last time', () => {
    render(<Harness advice="Brew a little longer" />);
    expect(screen.getByText('You noted last time: Brew a little longer')).toBeInTheDocument();
  });

  it('compares with the last brew and nudges towards one change', async () => {
    const user = userEvent.setup();
    render(<Harness lastBrew={recipeOf(makeSession())} />);
    expect(screen.getByText('Same as last time.')).toBeInTheDocument();
    expect(screen.getByLabelText('Grind setting')).toHaveAccessibleDescription('Last: 20');
    await user.click(screen.getByRole('button', { name: 'More grind setting' }));
    expect(screen.getByText('Changed since last time: grind 20 → 21')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'More coffee' }));
    expect(screen.getByText(/one thing at a time/)).toBeInTheDocument();
  });

  it('speaks the ratio when an amount is left, not while typing', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const water = screen.getByLabelText('Water');
    await user.clear(water);
    await user.type(water, '300');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await user.tab();
    expect(screen.getByRole('status')).toHaveTextContent('Ratio 1:15.0');
  });
});
