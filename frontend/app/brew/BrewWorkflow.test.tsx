import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

import type { BrewingSession, SessionListItem } from '@/lib/api/types';
import { brewAgainHref, UNREACHABLE_MESSAGE } from '@/lib/brew/recipe';
import { saveHousehold } from '@/lib/household/names';
import { makeBean, makeGrinder, makeMethods, makeSession } from '@/test/fixtures';

import { BrewWorkflow, type BrewClient } from './BrewWorkflow';

function page<T>(items: T[]) {
  return { data: { items, total: items.length, page: 1, pageSize: 50, hasMore: false } };
}

const lastBrew = makeSession({ id: 'last', coffeeGrams: 15, waterGrams: 240, grindSetting: 24, rating: 8.5 });

/** A client whose answers can be replaced per test. */
function makeClient() {
  return {
    beans: { getActive: vi.fn<BrewClient['beans']['getActive']>(async () => ({ data: [makeBean()] })) },
    grinders: { list: vi.fn<BrewClient['grinders']['list']>(async () => page([makeGrinder()])) },
    methods: { list: vi.fn<BrewClient['methods']['list']>(async () => ({ data: makeMethods() })) },
    sessions: {
      list: vi.fn<BrewClient['sessions']['list']>(async () => page<SessionListItem>([])),
      create: vi.fn<BrewClient['sessions']['create']>(async () => ({ data: makeSession({ id: 'new' }) })),
      recordResult: vi.fn<BrewClient['sessions']['recordResult']>(async () => ({
        data: {} as BrewingSession,
      })),
      delete: vi.fn<BrewClient['sessions']['delete']>(async () => ({ data: undefined })),
    },
  };
}

let client: ReturnType<typeof makeClient>;
let user: ReturnType<typeof userEvent.setup>;

const press = (name: string | RegExp) => user.click(screen.getByRole('button', { name }));
const field = (name: string) => screen.getByLabelText(name);
const pick = async (label: string, option: string) => {
  await user.click(field(label));
  await user.click(within(screen.getByRole('listbox')).getByText(option));
};

/** Render and wait until the equipment has loaded. */
async function open(search = '') {
  window.history.replaceState(null, '', `/brew${search}`);
  render(<BrewWorkflow client={client} />);
  await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
}

/** Go from an empty form to a running brew. */
async function startBrew() {
  await open();
  await pick('Coffee Bean', 'Yirgacheffe');
  await pick('Grinder', 'Comandante C40');
  await pick('Brewing Method', 'V60');
  await press('Next');
  await press('Start brew');
  await screen.findByRole('timer');
}

beforeEach(() => {
  client = makeClient();
  user = userEvent.setup();
  window.localStorage.clear();
});
afterEach(() => vi.unstubAllGlobals());

describe('starting a brew', () => {
  it('names what is missing and opens the field', async () => {
    await open();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
    await press('Grinder');
    await user.click(within(screen.getByRole('listbox')).getByText('Comandante C40'));
    expect(screen.queryByRole('button', { name: 'Grinder' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Coffee bean' })).toBeInTheDocument();
  });

  it('fills in a dose the method accepts, and blocks one it does not', async () => {
    await open();
    await pick('Coffee Bean', 'Yirgacheffe');
    await pick('Grinder', 'Comandante C40');
    await pick('Brewing Method', 'Espresso');
    await press('Next');
    expect(field('Coffee')).toHaveValue(18);
    expect(field('Water')).toHaveValue(36);
    await user.clear(field('Water'));
    await user.type(field('Water'), '320');
    expect(screen.getByRole('button', { name: 'Start brew' })).toBeDisabled();
    await press('Water: 10–75 g');
    expect(field('Water')).toHaveFocus();
    await press('Back');
    expect(field('Coffee Bean')).toBeInTheDocument();
  });

  it('saves the brew as in progress and summarises the choices', async () => {
    await startBrew();
    expect(client.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ beanId: 'bean-1', brewingMethod: 'V60', inProgress: true, rating: null })
    );
    expect(screen.getByText('✓ Yirgacheffe · Comandante C40 · V60')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Brew & rate' })).toHaveFocus();
    expect(screen.getByText('Step 3 of 3. 20 g : 320 g · 1:16.0 · grind 20')).toBeInTheDocument();
  });

  it.each([
    [async () => ({ error: 'Insufficient bean quantity: 5g available, 20g required' }), /5g available/],
    [async () => ({ error: 'Failed to fetch' }), UNREACHABLE_MESSAGE],
    [() => Promise.reject(new Error('Failed to fetch')), UNREACHABLE_MESSAGE],
    // skipcq: JS-0114
    [() => Promise.reject('boom'), 'Something went wrong. Try again.'],
  ])('stays on the amounts when it cannot start (%#)', async (create, message) => {
    client.sessions.create.mockImplementation(create);
    await open();
    await pick('Coffee Bean', 'Yirgacheffe');
    await pick('Grinder', 'Comandante C40');
    await pick('Brewing Method', 'V60');
    await press('Next');
    await press('Start brew');
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Start brew' })).toBeEnabled();
  });
});

describe('starting from an earlier brew', () => {
  beforeEach(() => {
    client.beans.getActive.mockResolvedValue({
      data: [
        makeBean({ lastBrew }),
        makeBean({ id: 'bean-2', name: 'Huila', lastBrew: { ...lastBrew, beanId: 'bean-2', createdAt: '2026-05-01T00:00:00Z', rating: null } }),
        makeBean({ id: 'bean-3', name: 'New bag' }),
      ],
    });
  });

  it('repeats the newest brew in two taps', async () => {
    await open();
    expect(screen.getByText('Yirgacheffe · V60 · 8.5')).toBeInTheDocument();
    await press('Repeat this brew');
    expect(screen.getByText('Same as last time.')).toBeInTheDocument();
    await press('Start brew');
    expect(client.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ coffeeGrams: 15, waterGrams: 240, grindSetting: 24 })
    );
  });

  it('offers an unrated brew too', async () => {
    client.beans.getActive.mockResolvedValue({ data: [makeBean({ lastBrew: { ...lastBrew, rating: null } })] });
    await open();
    expect(screen.getByText('Yirgacheffe · V60')).toBeInTheDocument();
  });

  it('fills in a bean’s last recipe, and drops it when the method changes', async () => {
    await open();
    await pick('Coffee Bean', 'Huila');
    await press('Next');
    expect(field('Coffee')).toHaveValue(15);
    await press('Back');
    await pick('Brewing Method', 'Espresso');
    await press('Next');
    expect(field('Coffee')).toHaveValue(18);
    expect(screen.queryByText(/last time/)).not.toBeInTheDocument();
    await press('Back');
    await pick('Brewing Method', 'V60');
    await press('Next');
    expect(field('Coffee')).toHaveValue(15);
  });

  it('remembers the grind of each grinder', async () => {
    client.grinders.list.mockResolvedValue(page([makeGrinder(), makeGrinder({ id: 'g2', brand: 'Baratza', model: 'Encore' })]));
    client.sessions.list.mockResolvedValue(page([makeSession({ grinderId: 'g2', grindSetting: 14 })]));
    await open();
    await pick('Coffee Bean', 'New bag');
    await pick('Brewing Method', 'V60');
    await pick('Grinder', 'Baratza Encore');
    await press('Next');
    expect(field('Grind setting')).toHaveValue(14);
  });

  it('opens a Brew again link filled in, without logging anything', async () => {
    await open(brewAgainHref(lastBrew).replace('/brew', ''));
    await press('Next');
    expect(field('Grind setting')).toHaveValue(24);
    expect(client.sessions.create).not.toHaveBeenCalled();
  });

  it('asks again for equipment that is gone', async () => {
    await open('?beanId=gone&grinderId=gone&brewingMethod=V60');
    expect(screen.getByRole('button', { name: 'Coffee bean' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Grinder' })).toBeInTheDocument();
  });

  it('keeps the amounts when the limits could not be loaded', async () => {
    client.methods.list.mockResolvedValue({ error: 'nope' });
    await open();
    await pick('Coffee Bean', 'New bag');
    await pick('Brewing Method', 'Espresso');
    await pick('Grinder', 'Comandante C40');
    await press('Next');
    expect(field('Coffee')).toHaveValue(20);
    expect(screen.queryByText(UNREACHABLE_MESSAGE)).not.toBeInTheDocument();
  });
});

describe('pre-ground coffee', () => {
  beforeEach(() => {
    client.beans.getActive.mockResolvedValue({
      data: [makeBean({ name: 'Ground', preGround: true }), makeBean({ id: 'bean-2', name: 'Whole' })],
    });
  });

  it('is brewed without a grinder, even when none is set up', async () => {
    client.grinders.list.mockResolvedValue(page([]));
    await open();
    await pick('Coffee Bean', 'Ground');
    expect(screen.getByText(/no grinder is needed/)).toBeInTheDocument();
    expect(screen.queryByLabelText('Grinder')).not.toBeInTheDocument();
    await pick('Brewing Method', 'V60');
    await press('Next');
    expect(screen.getByText('✓ Ground · V60')).toBeInTheDocument();
    expect(screen.queryByLabelText('Grind setting')).not.toBeInTheDocument();
    await press('Start brew');
    expect(client.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ grinderId: null, grindSetting: null })
    );
  });

  it('asks for a grinder again when whole beans are chosen', async () => {
    await open();
    await pick('Coffee Bean', 'Ground');
    await pick('Coffee Bean', 'Whole');
    expect(screen.getByRole('button', { name: 'Grinder' })).toBeInTheDocument();
    await pick('Grinder', 'Comandante C40');
    await pick('Brewing Method', 'V60');
    await press('Next');
    expect(field('Grind setting')).toHaveValue(20);
  });

  it('compares with its last brew', async () => {
    const brew = { ...lastBrew, grinderId: null, grindSetting: null };
    client.beans.getActive.mockResolvedValue({ data: [makeBean({ preGround: true, lastBrew: brew })] });
    await open(brewAgainHref(brew).replace('/brew', ''));
    await press('Next');
    expect(screen.getByText('Same as last time.')).toBeInTheDocument();
  });

  it('reads naturally as one sentence', async () => {
    await open('?beanId=bean-1');
    await press('Show as one sentence');
    expect(screen.queryByLabelText('Grinder')).not.toBeInTheDocument();
    expect(screen.getByText(/, already ground, with/)).toBeInTheDocument();
  });
});

describe('scanning a bag', () => {
  const BARCODE = '8000070020580';
  const scan = async () => {
    await press('Scan bag');
    await user.type(field('Or type the number'), `${BARCODE}{Enter}`);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  };

  it('chooses the oldest open bag and its last recipe', async () => {
    client.beans.getActive.mockResolvedValue({
      data: [
        makeBean({ id: 'newer', name: 'Newer', barcode: BARCODE, roastDate: '2026-06-10' }),
        makeBean({ name: 'Older', barcode: BARCODE, lastBrew }),
      ],
    });
    await open();
    await scan();
    await press('Next');
    expect(screen.getByText('✓ Older · Comandante C40 · V60')).toBeInTheDocument();
    expect(field('Grind setting')).toHaveValue(24);
  });

  it('offers to add a bag it does not know, until another is chosen', async () => {
    await open();
    await scan();
    expect(screen.getByRole('link', { name: 'Add this bag' })).toHaveAttribute('href', `/beans?barcode=${BARCODE}`);
    await pick('Coffee Bean', 'Yirgacheffe');
    expect(screen.queryByRole('link', { name: 'Add this bag' })).not.toBeInTheDocument();
  });

  it('can be closed without scanning', async () => {
    await open();
    await press('Scan bag');
    await press('Close');
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });
});

describe('finishing a brew', () => {
  it('saves the result and offers the page for the next brew', async () => {
    await startBrew();
    await press('Stop');
    await press('Rating 8');
    await press('Save brew');
    expect(client.sessions.recordResult).toHaveBeenCalledWith(
      'new',
      expect.objectContaining({ rating: 8, brewTimeSeconds: expect.any(Number) })
    );
    expect(await screen.findByText('Brew saved.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled();
  });

  it('keeps the result on screen when saving fails', async () => {
    client.sessions.recordResult.mockResolvedValue({ error: 'Failed to fetch' });
    await startBrew();
    await press('Rating 8');
    await press('Save brew');
    expect(await screen.findByText(UNREACHABLE_MESSAGE)).toBeInTheDocument();
    expect(screen.getByText('Rating: 8.0 / 10')).toBeInTheDocument();
  });

  it('reopens the same brew on Undo', async () => {
    await startBrew();
    await press('Rating 8');
    await press('Save brew');
    await screen.findByText('Brew saved.');
    // A stray tap elsewhere keeps the offer open.
    await user.click(document.body);
    await press('Undo');
    expect(screen.getByText('Rating: 8.0 / 10')).toBeInTheDocument();
    await press('Save brew');
    expect(client.sessions.recordResult).toHaveBeenCalledTimes(2);
    expect(client.sessions.recordResult).toHaveBeenLastCalledWith('new', expect.objectContaining({ rating: 8 }));
    expect(client.sessions.create).toHaveBeenCalledTimes(1);
  });

  it('puts the Undo offer away on Escape', async () => {
    await startBrew();
    await press('Save brew');
    await screen.findByText('Brew saved.');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByText('Brew saved.')).not.toBeInTheDocument());
  });

  it('deletes a cancelled brew but keeps its recipe', async () => {
    await startBrew();
    await press('Rating 8');
    await press('Cancel brew');
    expect(client.sessions.delete).toHaveBeenCalledWith('new');
    expect(await screen.findByRole('button', { name: 'Start brew' })).toBeEnabled();
    await press('Start brew');
    await screen.findByRole('timer');
    expect(screen.getByText('Rating: not rated')).toBeInTheDocument();
  });

  it('restarts the timer', async () => {
    await startBrew();
    await press('Stop');
    await press('Restart');
    expect(screen.getByRole('button', { name: 'Stop' })).toBeInTheDocument();
  });
});

describe('a brew left open', () => {
  const openBrew = makeSession({
    id: 'open',
    inProgress: true,
    brewedBy: 'Sam',
    brewTimeSeconds: 200,
  });

  it('can be finished after a reload', async () => {
    client.sessions.list.mockResolvedValue(page([openBrew]));
    await open();
    await press('Finish brew');
    expect(screen.getByRole('timer')).toHaveTextContent('3:20');
    await press('Save brew');
    expect(client.sessions.recordResult).toHaveBeenCalledWith('open', expect.anything());
  });

  it('keeps counting from when it was started', async () => {
    const createdAt = new Date(Date.now() - 60_000).toISOString();
    client.sessions.list.mockResolvedValue(
      page([{ ...openBrew, brewTimeSeconds: null, brewedBy: null, createdAt }])
    );
    await open();
    await press('Finish brew');
    expect(screen.getByRole('timer')).toHaveTextContent(/^1:0/);
  });

  it('can be discarded', async () => {
    client.sessions.list.mockResolvedValueOnce(page([openBrew]));
    await open();
    await press('Discard');
    expect(client.sessions.delete).toHaveBeenCalledWith('open');
    await waitFor(() => expect(screen.queryByText('Brew in progress')).not.toBeInTheDocument());
  });
});

describe('the one-sentence view', () => {
  it('starts a brew from one screen and is remembered', async () => {
    await open();
    await press('Show as one sentence');
    expect(window.localStorage.getItem('sump-it.brew-view')).toBe('sentence');
    expect(screen.getByRole('button', { name: 'Start brew' })).toBeDisabled();
    await user.selectOptions(field('Coffee bean'), 'Yirgacheffe');
    await user.selectOptions(field('Grinder'), 'Comandante C40');
    await user.selectOptions(field('Brewing method'), 'Espresso');
    expect(field('Coffee')).toHaveValue(18);
    await user.clear(field('Grind setting'));
    await user.type(field('Grind setting'), '9');
    await press('Start brew');
    expect(client.sessions.create).toHaveBeenCalledWith(
      expect.objectContaining({ brewingMethod: 'Espresso', grindSetting: 9 })
    );
    expect(await screen.findByRole('timer')).toBeInTheDocument();
  });

  it('opens in the remembered view and repeats a brew there', async () => {
    window.localStorage.setItem('sump-it.brew-view', 'sentence');
    client.beans.getActive.mockResolvedValue({ data: [makeBean({ lastBrew })] });
    await open();
    await press('Repeat this brew');
    expect(field('Grind setting')).toHaveValue(24);
    await press('Show as steps');
    expect(field('Coffee Bean')).toBeInTheDocument();
  });
});

describe('two coffee drinkers', () => {
  it('stores names and suggests whoever did not brew last', async () => {
    client.sessions.list.mockResolvedValue(page([makeSession({ brewedBy: 'Sam' })]));
    await open();
    await press('Two coffee drinkers? Add names');
    await user.type(field('First person'), 'Sam');
    await user.type(field('Second person'), 'Alex');
    await press('Save names');
    expect(screen.getByRole('button', { name: 'Alex' })).toHaveAttribute('aria-pressed', 'true');
    await press('Sam');
    expect(screen.getByRole('button', { name: 'Sam' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('can change the names', async () => {
    saveHousehold(['Sam', 'Alex']);
    await open();
    await press('Change names');
    expect(field('Second person')).toHaveValue('Alex');
    await user.clear(field('Second person'));
    await press('Save names');
    await press('Two coffee drinkers? Add names');
    expect(field('First person')).toHaveValue('Sam');
  });
});

describe('loading', () => {
  it.each([
    async () => ({ error: 'Failed to fetch' }),
    () => Promise.reject(new Error('adapter blew up')),
  ])('explains a failure and tries again (%#)', async (getActive) => {
    client.beans.getActive.mockImplementationOnce(getActive);
    await open();
    expect(screen.getByText(UNREACHABLE_MESSAGE)).toBeInTheDocument();
    await press('Try again');
    await waitFor(() => expect(screen.queryByText(UNREACHABLE_MESSAGE)).not.toBeInTheDocument());
  });

  it('treats empty answers as no equipment', async () => {
    client.beans.getActive.mockResolvedValue({ data: undefined });
    client.grinders.list.mockResolvedValue({ data: undefined });
    client.sessions.list.mockResolvedValue({ data: undefined });
    await open();
    expect(screen.getByRole('link', { name: 'Add your first bag' })).toBeInTheDocument();
  });

  it('defaults to the real client when none is injected', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new Error('network disabled in test'))));
    render(<BrewWorkflow />);
    expect(await screen.findByText(UNREACHABLE_MESSAGE)).toBeInTheDocument();
  });
});
