import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import { emptyBrewForm, type BrewFormData } from '@/lib/brew/recipe';
import { BREWING_METHODS } from '@/lib/brewing-methods';
import { makeBean, makeGrinder, makeSession } from '@/test/fixtures';

import { BeanSelector } from './BeanSelector';

function setup(
  props: Partial<Parameters<typeof BeanSelector>[0]> = {},
  formOverrides: Partial<BrewFormData> = {}
) {
  const updateFormData = vi.fn();
  render(
    <BeanSelector
      formData={{ ...emptyBrewForm(), ...formOverrides }}
      updateFormData={updateFormData}
      beans={[makeBean()]}
      grinders={[makeGrinder()]}
      isLoading={false}
      {...props}
    />
  );
  return { updateFormData };
}

const today = new Date().toISOString().slice(0, 10);

describe('BeanSelector', () => {
  it('renders a spinner while loading', () => {
    setup({ isLoading: true });
    expect(screen.getByRole('progressbar')).toBeInTheDocument();
  });

  it('links to adding beans and grinders when there are none', () => {
    setup({ beans: [], grinders: [] });
    expect(screen.getByRole('link', { name: 'Add your first bag' })).toHaveAttribute('href', '/beans');
    expect(screen.getByRole('link', { name: 'Add your grinder' })).toHaveAttribute('href', '/grinders');
  });

  it('shows what is left in each bag before one is chosen', async () => {
    const user = userEvent.setup();
    const { updateFormData } = setup({
      beans: [
        makeBean({ remainingGrams: 14, lastBrew: makeSession({ coffeeGrams: 20 }) }),
        makeBean({ id: 'bean-2', name: 'House', remainingGrams: null }),
      ],
    });
    await user.click(screen.getByLabelText('Coffee Bean'));
    const list = within(screen.getByRole('listbox'));
    expect(list.getByText(/14 g left • 0 brews left/)).toBeInTheDocument();
    expect(list.getAllByText(/left/)).toHaveLength(1);
    await user.click(list.getByText('Yirgacheffe'));
    expect(updateFormData).toHaveBeenCalledWith({ beanId: 'bean-1' });
  });

  it('shows freshness and brews left for the chosen bean', () => {
    setup(
      { beans: [makeBean({ roastDate: today, remainingGrams: 60, lastBrew: makeSession() })] },
      { beanId: 'bean-1' }
    );
    expect(screen.getByText('Fresh beans')).toBeInTheDocument();
    expect(screen.getByText('3 brews left')).toBeInTheDocument();
  });

  it('marks an old bag, and one too small for another brew', () => {
    setup(
      { beans: [makeBean({ roastDate: '2020-01-01', remainingGrams: 5, lastBrew: makeSession() })] },
      { beanId: 'bean-1' }
    );
    expect(screen.getByText('Aged beans')).toBeInTheDocument();
    expect(screen.getByText('0 brews left')).toBeInTheDocument();
  });

  it('does not guess freshness without a roast date', async () => {
    const user = userEvent.setup();
    setup({ beans: [makeBean({ roastDate: null })] }, { beanId: 'bean-1' });
    expect(screen.queryByText(/Fresh|Aged/)).not.toBeInTheDocument();
    await user.click(screen.getByLabelText('Coffee Bean'));
    expect(within(screen.getByRole('listbox')).getByText('Ethiopia • 250 g left')).toBeInTheDocument();
  });

  it('shows no count for a bean that was never brewed', () => {
    setup({}, { beanId: 'bean-1' });
    expect(screen.queryByText(/brews? left/)).not.toBeInTheDocument();
  });

  it('selects a grinder and links to managing them', async () => {
    const user = userEvent.setup();
    const { updateFormData } = setup();
    expect(screen.getByRole('link', { name: 'Manage grinders' })).toHaveAttribute('href', '/grinders');
    await user.click(screen.getByLabelText('Grinder'));
    await user.click(within(screen.getByRole('listbox')).getByText('Comandante C40'));
    expect(updateFormData).toHaveBeenCalledWith({ grinderId: 'grinder-1' });
  });

  it.each(BREWING_METHODS)('selects $label using its contract value', async ({ value, label }) => {
    const user = userEvent.setup();
    const { updateFormData } = setup();
    await user.click(screen.getByLabelText('Brewing Method'));
    await user.click(within(screen.getByRole('listbox')).getByText(label));
    expect(updateFormData).toHaveBeenCalledWith({ brewingMethod: value });
  });
});
