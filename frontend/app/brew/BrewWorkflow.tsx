// Brew-logging workflow: choose equipment, set the amounts, start the brew,
// then time and rate it.
//
// Starting saves the brew as in progress (ADR 0005), so a reload, a locked
// phone or another screen can pick it up. Data flows through the injected typed
// client, so tests supply a fake with no network. Pure logic lives in
// `lib/brew/recipe.ts`.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Button, Container, Link, Paper, Snackbar, Stack, Typography } from '@mui/material';

import { coffeeBrewerClient, type ApiResponse } from '@/lib/trpc/client';
import type {
  ActiveBean,
  BrewingSession,
  Grinder,
  MethodRecipe,
  SessionListItem,
} from '@/lib/api/types';
import {
  describeAmounts,
  emptyBrewForm,
  equipmentIssues,
  formToResultRequest,
  formToSessionRequest,
  grindFor,
  newestBrew,
  parameterIssues,
  recipeFromQuery,
  recipeOf,
  toFriendlyError,
  UNREACHABLE_MESSAGE,
  withGrindOf,
  type BrewFormData,
} from '@/lib/brew/recipe';
import { bagToOpen } from '@/lib/beans/barcode';
import { nextBrewer, readHousehold, saveHousehold, type Household } from '@/lib/household/names';
import { methodLabel } from '@/lib/sessions/history';
import { readStored, writeStored } from '@/lib/storage';

import { BarcodeScanner } from '@/app/shared/BarcodeScanner';
import { SpokenStatus } from '@/app/shared/SpokenStatus';
import { BeanSelector } from './BeanSelector';
import { BrewFeedback } from './BrewFeedback';
import { BrewingParameters } from './BrewingParameters';
import { BrewSentence } from './BrewSentence';
import { HouseholdPicker } from './HouseholdPicker';
import { IntegratedVerticalStepper } from './IntegratedVerticalStepper';
import { IssueChips } from './IssueChips';
import { RepeatCard, ResumeCard } from './StartCards';

/** The subset of the typed client this workflow needs. */
export interface BrewClient {
  beans: Pick<typeof coffeeBrewerClient.beans, 'getActive'>;
  grinders: Pick<typeof coffeeBrewerClient.grinders, 'list'>;
  methods: typeof coffeeBrewerClient.methods;
  sessions: Pick<typeof coffeeBrewerClient.sessions, 'list' | 'create' | 'recordResult' | 'delete'>;
}

/** Props for {@link BrewWorkflow}. */
export interface BrewWorkflowProps {
  /** Injected client; defaults to the real typed client. */
  client?: BrewClient;
}

const STEPS = ['Equipment', 'Amounts', 'Brew & rate'];
const INSTRUCTIONS = [
  'Choose the bean, grinder and method.',
  'Set the amounts, then tap Start brew as the water goes on.',
  'Stop the timer when the coffee is done.',
];
const VIEW_KEY = 'sump-it.brew-view';

/**
 * Call the client without trusting it to resolve. The real client never
 * rejects, but it is injected, and a rejection must not strand the page.
 */
async function attempt<T>(call: () => Promise<ApiResponse<T>>): Promise<ApiResponse<T>> {
  try {
    return await call();
  } catch (error) {
    return { error: error instanceof Error ? error.message : 'Something went wrong. Try again.' };
  }
}

/** The whole brew page. */
export function BrewWorkflow({ client = coffeeBrewerClient }: BrewWorkflowProps) {
  const [step, setStep] = useState(0);
  const [form, setForm] = useState<BrewFormData>(emptyBrewForm);
  const [asSentence, setAsSentence] = useState(false);

  const [beans, setBeans] = useState<ActiveBean[]>([]);
  const [grinders, setGrinders] = useState<Grinder[]>([]);
  const [methods, setMethods] = useState<MethodRecipe[]>([]);
  const [recent, setRecent] = useState<SessionListItem[]>([]);
  const [household, setHousehold] = useState<Household>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [scanning, setScanning] = useState(false);
  /** A scanned barcode that is not on any open bag. */
  const [unknownBag, setUnknownBag] = useState<string | null>(null);

  /** The brew on step 3: which record it is and when the water went on. */
  const [started, setStarted] = useState<{ id: string; at: number } | null>(null);
  const [saved, setSaved] = useState<{ id: string; at: number; form: BrewFormData } | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    const [beansRes, grindersRes, methodsRes, sessionsRes] = await Promise.all([
      attempt(() => client.beans.getActive()),
      attempt(() => client.grinders.list()),
      attempt(() => client.methods.list()),
      attempt(() => client.sessions.list({ limit: 50 })),
    ]);
    // Without the limits the backend still checks the brew when it starts.
    setLoadError(beansRes.error ?? grindersRes.error ?? sessionsRes.error ? UNREACHABLE_MESSAGE : null);
    const loaded = {
      beans: beansRes.data ?? [],
      grinders: grindersRes.data?.items ?? [],
      recent: sessionsRes.data?.items ?? [],
    };
    setBeans(loaded.beans);
    setGrinders(loaded.grinders);
    setRecent(loaded.recent);
    setMethods(methodsRes.data ?? []);
    setLoading(false);
    return loaded;
  }, [client]);

  useEffect(() => {
    const names = readHousehold();
    setHousehold(names);
    setAsSentence(readStored(VIEW_KEY) === 'sentence');
    void load().then((loaded) => {
      const linked = recipeFromQuery(window.location.search);
      setForm((current) => {
        const next = { ...current, ...withKnownEquipment(linked, loaded.beans, loaded.grinders) };
        return {
          ...withGrindOf(next, loaded.beans.find(({ id }) => id === next.beanId)),
          brewedBy: nextBrewer(names, loaded.recent[0]?.brewedBy),
        };
      });
    });
  }, [load]);

  const bean = beans.find(({ id }) => id === form.beanId);
  const grinder = grinders.find(({ id }) => id === form.grinderId);
  const limits = methods.find(({ method }) => method === form.brewingMethod);
  // Amounts only compare within the same method, and grind within a grinder.
  const lastBrew =
    bean?.lastBrew?.brewingMethod === form.brewingMethod && (bean.lastBrew.grinderId ?? '') === form.grinderId
      ? recipeOf(bean.lastBrew)
      : undefined;
  const openBrew = recent.find(({ inProgress }) => inProgress);
  const repeatable = newestBrew(
    beans.flatMap((candidate) =>
      candidate.lastBrew ? [{ bean: candidate, createdAt: candidate.lastBrew.createdAt }] : []
    )
  )?.bean;

  const update = (updates: Partial<BrewFormData>) => setForm((current) => ({ ...current, ...updates }));

  /** Apply an equipment choice, filling in what is known to go with it. */
  const chooseEquipment = (updates: Partial<BrewFormData>) => {
    if (updates.beanId) {
      setUnknownBag(null);
    }
    let next = { ...form, ...updates };
    const chosenBean = beans.find(({ id }) => id === next.beanId);
    const brews: BrewingSession[] = [
      ...recent,
      ...beans.flatMap(({ lastBrew: brew }) => (brew ? [brew] : [])),
    ];
    if (updates.beanId && chosenBean?.lastBrew) {
      Object.assign(next, withKnownEquipment(recipeOf(chosenBean.lastBrew), beans, grinders));
    } else if (updates.brewingMethod) {
      const defaults = methods.find(({ method }) => method === updates.brewingMethod);
      if (chosenBean?.lastBrew?.brewingMethod === updates.brewingMethod) {
        const { coffeeGrams, waterGrams, waterTempCelsius } = recipeOf(chosenBean.lastBrew);
        Object.assign(next, { coffeeGrams, waterGrams, waterTempCelsius });
      } else if (defaults) {
        next.coffeeGrams = defaults.defaultCoffeeGrams;
        next.waterGrams = defaults.defaultWaterGrams;
        next.waterTempCelsius = undefined;
      }
    }
    next = withGrindOf(next, chosenBean);
    const chosenGrinder = grinders.find(({ id }) => id === next.grinderId);
    if (chosenGrinder && (updates.grinderId || updates.brewingMethod)) {
      next.grindSetting = grindFor(chosenGrinder, next.brewingMethod, brews, next.grindSetting);
    }
    setForm(next);
  };

  /** Choose the bag with this barcode, or offer to add it. */
  const chooseScanned = (barcode: string) => {
    setScanning(false);
    const bag = bagToOpen(beans, barcode);
    if (bag) {
      chooseEquipment({ beanId: bag.id });
    } else {
      setUnknownBag(barcode);
    }
  };

  const amountIssues = parameterIssues(form, limits, grinder, bean?.remainingGrams);
  const issues = asSentence
    ? [...equipmentIssues(form), ...amountIssues]
    : step === 0
      ? equipmentIssues(form)
      : amountIssues;

  /** Run a request with the buttons locked; true when it succeeded. */
  const run = async <T,>(call: () => Promise<ApiResponse<T>>, onSuccess: (data: T | undefined) => void) => {
    setBusy(true);
    setError(null);
    const response = await attempt(call);
    setBusy(false);
    if (response.error) {
      setError(toFriendlyError(response.error));
      return;
    }
    onSuccess(response.data);
  };

  const startBrew = () =>
    run(
      () => client.sessions.create(formToSessionRequest(form)),
      (session) => {
        setSaved(null);
        setStarted({ id: (session as BrewingSession).id, at: Date.now() });
        setStep(2);
      }
    );

  const saveBrew = ({ id, at }: { id: string; at: number }) =>
    run(
      () => client.sessions.recordResult(id, formToResultRequest(form)),
      () => {
        setSaved({ id, at, form });
        setStarted(null);
        setForm({ ...emptyBrewForm(), brewedBy: nextBrewer(household, form.brewedBy) });
        setStep(0);
        void load();
      }
    );

  /** Delete the brew and return its coffee, keeping the recipe on screen. */
  const cancelBrew = (id: string) =>
    run(
      () => client.sessions.delete(id),
      () => {
        setStarted(null);
        setForm({
          ...form,
          brewTimeSeconds: undefined,
          rating: undefined,
          secondRating: undefined,
          tastingNotes: undefined,
          feedback: undefined,
          suggestions: undefined,
        });
        setStep(1);
        void load();
      }
    );

  const resume = (brew: SessionListItem) => {
    setForm({
      ...recipeOf(brew),
      brewedBy: brew.brewedBy ?? undefined,
      brewTimeSeconds: brew.brewTimeSeconds ?? undefined,
    });
    setStarted({ id: brew.id, at: Date.parse(brew.createdAt) });
    setStep(2);
  };

  const switchView = () => {
    writeStored(VIEW_KEY, asSentence ? 'steps' : 'sentence');
    setAsSentence(!asSentence);
    setStep(0);
  };

  const equipment = [bean?.name, grinder && `${grinder.brand} ${grinder.model}`, methodLabel(form.brewingMethod)]
    .filter(Boolean)
    .join(' · ');
  const summaries = [equipment, describeAmounts(form)];

  const content = [
    <BeanSelector
      key="equipment"
      formData={form}
      updateFormData={chooseEquipment}
      beans={beans}
      grinders={grinders}
      isLoading={loading}
    />,
    <BrewingParameters
      key="amounts"
      formData={form}
      updateFormData={update}
      limits={limits}
      selectedGrinder={grinder}
      lastBrew={lastBrew}
      advice={lastBrew && bean?.lastBrew?.suggestions}
    />,
    started && (
      <BrewFeedback
        key="result"
        formData={form}
        updateFormData={update}
        startedAt={started.at}
        onRestart={() => setStarted({ ...started, at: Date.now() })}
        limits={limits}
        grinder={grinder}
        household={household}
      />
    ),
  ];
  const sentence = asSentence && !started;

  return (
    <Container maxWidth="md" component="main">
      <Box sx={{ py: 3 }}>
        <Stack direction="row" justifyContent="space-between" alignItems="center">
          <Typography variant="h4" component="h1" color="primary" fontWeight={600}>
            Brew
          </Typography>
          {!started && (
            <Button size="small" onClick={switchView}>
              {asSentence ? 'Show as steps' : 'Show as one sentence'}
            </Button>
          )}
        </Stack>

        {loadError && (
          <Alert
            severity="error"
            sx={{ mt: 2 }}
            action={
              <Button color="inherit" onClick={() => void load()}>
                Try again
              </Button>
            }
          >
            {loadError}
          </Alert>
        )}
        {!started && openBrew && (
          <ResumeCard
            brew={openBrew}
            busy={busy}
            onFinish={() => resume(openBrew)}
            onDiscard={() => void run(() => client.sessions.delete(openBrew.id), () => void load())}
          />
        )}
        {step === 0 && !openBrew && repeatable && form.beanId === '' && (
          <RepeatCard
            bean={repeatable}
            onRepeat={() => {
              chooseEquipment({ beanId: repeatable.id });
              if (!asSentence) {
                setStep(1);
              }
            }}
          />
        )}

        <Paper elevation={1} sx={{ p: { xs: 2, sm: 4 }, mt: 2 }}>
          {step === 0 && (
            <HouseholdPicker
              household={household}
              onNames={(names) => {
                const next = saveHousehold(names);
                setHousehold(next);
                update({ brewedBy: nextBrewer(next, recent[0]?.brewedBy) });
              }}
              brewedBy={form.brewedBy}
              onBrewedBy={(brewedBy) => update({ brewedBy })}
            />
          )}

          {step === 0 && !loading && (
            <Button variant="outlined" onClick={() => setScanning(true)} sx={{ mb: 2, minHeight: 48 }}>
              Scan bag
            </Button>
          )}
          {step === 0 && unknownBag && (
            <Alert severity="info" sx={{ mb: 2 }}>
              None of your open bags has this barcode.{' '}
              <Link href={`/beans?barcode=${unknownBag}`}>Add this bag</Link>
            </Alert>
          )}
          {scanning && <BarcodeScanner onClose={() => setScanning(false)} onScan={chooseScanned} />}

          {sentence ? (
            <BrewSentence formData={form} updateFormData={chooseEquipment} beans={beans} grinders={grinders} />
          ) : (
            <IntegratedVerticalStepper
              steps={STEPS}
              activeStep={step}
              getStepInstructions={(index) => INSTRUCTIONS[index]}
              getStepContent={(index) => content[index]}
              getStepSummary={(index) => summaries[index]}
            />
          )}
          {/* Heard after the new step's heading, which takes the focus. */}
          <SpokenStatus>{!sentence && step > 0 && `Step ${step + 1} of 3. ${summaries[step - 1]}`}</SpokenStatus>

          <Box sx={{ mt: 3, pt: 3, borderTop: 1, borderColor: 'divider' }}>
            {!started && !loading && <IssueChips issues={issues} />}
            {error && (
              <Alert severity="error" sx={{ mb: 2 }}>
                {error}
              </Alert>
            )}
            <Stack direction={{ xs: 'column-reverse', sm: 'row' }} spacing={2} justifyContent="space-between">
              {started ? (
                <>
                  <Button
                    color="error"
                    size="large"
                    disabled={busy}
                    onClick={() => void cancelBrew(started.id)}
                  >
                    Cancel brew
                  </Button>
                  <Button
                    variant="contained"
                    color="success"
                    size="large"
                    disabled={busy}
                    onClick={() => void saveBrew(started)}
                    sx={{ minHeight: 56 }}
                  >
                    Save brew
                  </Button>
                </>
              ) : (
                <>
                  <Button
                    variant="outlined"
                    size="large"
                    disabled={step === 0}
                    onClick={() => setStep(0)}
                    sx={{ visibility: step === 0 ? 'hidden' : 'visible' }}
                  >
                    Back
                  </Button>
                  <Button
                    variant="contained"
                    size="large"
                    disabled={busy || issues.length > 0}
                    onClick={() => (sentence || step === 1 ? void startBrew() : setStep(1))}
                    sx={{ minHeight: 56 }}
                  >
                    {sentence || step === 1 ? 'Start brew' : 'Next'}
                  </Button>
                </>
              )}
            </Stack>
          </Box>
        </Paper>
      </Box>

      <Snackbar
        open={saved !== null}
        autoHideDuration={6000}
        onClose={(_event, reason) => {
          // A stray tap elsewhere must not take the Undo button away.
          if (reason !== 'clickaway') {
            setSaved(null);
          }
        }}
        message="Brew saved."
        action={
          saved && (
            <Button
              color="inherit"
              onClick={() => {
                // The brew was made; reopen it. Cancel brew returns the coffee.
                setForm(saved.form);
                setStarted(saved);
                setSaved(null);
                setStep(2);
              }}
            >
              Undo
            </Button>
          )
        }
      />
    </Container>
  );
}

/** Drop equipment that is no longer available, such as a retired grinder. */
function withKnownEquipment<T extends Partial<BrewFormData>>(
  recipe: T,
  beans: ActiveBean[],
  grinders: Grinder[]
): T {
  const known = { ...recipe };
  if (known.beanId && !beans.some(({ id }) => id === known.beanId)) {
    known.beanId = '';
  }
  if (known.grinderId && !grinders.some(({ id }) => id === known.grinderId)) {
    known.grinderId = '';
  }
  return known;
}
