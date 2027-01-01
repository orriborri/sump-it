// Brewing-session history: find, compare, rate and repeat brews (ticket #146).
//
// Wired through the injected typed client (`coffeeBrewerClient`) so
// the whole flow uses the ts-rs generated contract with no `any`. The client is
// injected via props (defaulting to the real client) so tests supply a fake and
// drive every branch to 100% coverage. All pure logic (param building, paging,
// formatting) lives in `lib/sessions/history.ts`; this component is a thin shell
// that wires it to MUI.
//
// The coffee theme (#8B4513 brown) and single-column layout match
// BrewWorkflow / BeanManager / GrinderManager.
'use client';

import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  FormControl,
  InputLabel,
  Link,
  MenuItem,
  Paper,
  Select,
  Stack,
  TextField,
  Typography,
} from '@mui/material';

import { RatingPicker } from '@/app/shared/RatingPicker';
import { TasteHints } from '@/app/shared/TasteHints';
import { coffeeBrewerClient } from '@/lib/trpc/client';
import type { BrewingSession, CoffeeBean, SessionListItem } from '@/lib/api/types';
import { brewAgainHref, recipeOf } from '@/lib/brew/recipe';
import { formatBrewTime } from '@/lib/format';
import { readHousehold, type Household } from '@/lib/household/names';
import {
  GRINDER_TYPE_OPTIONS,
  METHOD_OPTIONS,
  PERIOD_OPTIONS,
  activeFilterCount,
  buildListParams,
  emptyFilterForm,
  formatBrewedAt,
  formatRating,
  formatRatio,
  hasNextPage,
  hasPrevPage,
  isFiltered,
  methodLabel,
  pageSummary,
  type SessionFilterForm,
} from '@/lib/sessions/history';
import { GrindChart } from './GrindChart';

/** The subset of the typed client this component depends on. */
export interface SessionHistoryClient {
  beans: Pick<typeof coffeeBrewerClient.beans, 'list'>;
  sessions: Pick<typeof coffeeBrewerClient.sessions, 'list' | 'recordResult'>;
}

/** Props for {@link SessionHistory}. */
export interface SessionHistoryProps {
  /** Injectable client; defaults to the real typed REST client. */
  client?: SessionHistoryClient;
}

/** The grinder-type filter dropdown ("Any" plus one option per type). */
const GrinderTypeFilter: React.FC<{
  value: string;
  onChange: (value: string) => void;
}> = ({ value, onChange }) => (
  <FormControl fullWidth>
    <InputLabel id="grinder-type-filter-label">Grinder Type</InputLabel>
    <Select
      labelId="grinder-type-filter-label"
      label="Grinder Type"
      value={value}
      inputProps={{ 'aria-label': 'Grinder Type' }}
      onChange={(e) => onChange(e.target.value)}
    >
      <MenuItem value="">Any</MenuItem>
      {GRINDER_TYPE_OPTIONS.map((opt) => (
        <MenuItem key={opt.value} value={opt.value}>
          {opt.label}
        </MenuItem>
      ))}
    </Select>
  </FormControl>
);

/** The brewing-method filter dropdown ("Any" plus one option per method). */
const MethodFilter: React.FC<{
  value: string;
  onChange: (value: string) => void;
}> = ({ value, onChange }) => (
  <FormControl fullWidth>
    <InputLabel id="method-filter-label">Brewing Method</InputLabel>
    <Select
      labelId="method-filter-label"
      label="Brewing Method"
      value={value}
      inputProps={{ 'aria-label': 'Brewing Method' }}
      onChange={(e) => onChange(e.target.value)}
    >
      <MenuItem value="">Any</MenuItem>
      {METHOD_OPTIONS.map((opt) => (
        <MenuItem key={opt.value} value={opt.value}>
          {opt.label}
        </MenuItem>
      ))}
    </Select>
  </FormControl>
);

/** Props for {@link FilterPanel}. */
interface FilterPanelProps {
  /** The current filter form values. */
  form: SessionFilterForm;
  /** Updates a single filter field. */
  updateField: <K extends keyof SessionFilterForm>(key: K, value: SessionFilterForm[K]) => void;
  /** Clears all filters back to their empty state. */
  onReset: () => void;
}

/** The filter and search panel: text inputs, date range, dropdowns and reset. */
const FilterPanel: React.FC<FilterPanelProps> = ({ form, updateField, onReset }) => (
  <Paper elevation={1} sx={{ p: 3, mb: 4 }}>
    <Typography variant="h6" gutterBottom sx={{ color: 'primary.main' }}>
      Filter &amp; Search
    </Typography>
    <Stack spacing={2}>
      <TextField
        label="Search"
        placeholder="bean, origin, grinder or notes"
        value={form.search}
        onChange={(e) => updateField('search', e.target.value)}
        inputProps={{ 'aria-label': 'Search' }}
        fullWidth
      />
      <TextField
        label="Bean Origin"
        value={form.beanOrigin}
        onChange={(e) => updateField('beanOrigin', e.target.value)}
        inputProps={{ 'aria-label': 'Bean Origin' }}
        fullWidth
      />
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <TextField
          label="Roast Date From"
          type="date"
          value={form.roastDateFrom}
          onChange={(e) => updateField('roastDateFrom', e.target.value)}
          InputLabelProps={{ shrink: true }}
          inputProps={{ 'aria-label': 'Roast Date From' }}
          fullWidth
        />
        <TextField
          label="Roast Date To"
          type="date"
          value={form.roastDateTo}
          onChange={(e) => updateField('roastDateTo', e.target.value)}
          InputLabelProps={{ shrink: true }}
          inputProps={{ 'aria-label': 'Roast Date To' }}
          fullWidth
        />
      </Stack>
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
        <GrinderTypeFilter
          value={form.grinderType}
          onChange={(value) => updateField('grinderType', value)}
        />
        <MethodFilter
          value={form.brewingMethod}
          onChange={(value) => updateField('brewingMethod', value)}
        />
      </Stack>
      <TextField
        label="Minimum Rating"
        type="number"
        value={form.ratingMin}
        onChange={(e) => updateField('ratingMin', e.target.value)}
        inputProps={{ 'aria-label': 'Minimum Rating', min: 1, max: 10, step: 0.5 }}
        fullWidth
      />
      <Box>
        <Button variant="outlined" onClick={onReset}>
          Clear Filters
        </Button>
      </Box>
    </Stack>
  </Paper>
);

/** Props for {@link SessionCard}. */
interface SessionCardProps {
  session: SessionListItem;
  household: Household;
  /** Saves a rating or a note for next time; the rest of the result is kept. */
  onRate: (session: SessionListItem, ratings: Ratings) => void;
}

type Ratings = Partial<Pick<BrewingSession, 'rating' | 'secondRating' | 'suggestions'>>;

/** What was said about a brew, in the order it is read back. */
function notesOf(session: SessionListItem): [string, string][] {
  const notes: [string, string | null][] = [
    ['Taste', session.tastingNotes],
    ['Feedback', session.feedback],
    ['Next time', session.suggestions],
  ];
  return notes.filter((note): note is [string, string] => note[1] !== null);
}

/** One brew: when, what, how it was made, how it turned out. */
const SessionCard: React.FC<SessionCardProps> = ({ session, household, onRate }) => {
  const [rating, setRating] = useState(false);
  const [first = 'Rating', second] = household.length === 2 ? household : [];
  return (
    <Paper component="article" aria-label={`${session.beanName}, ${formatBrewedAt(session.createdAt)}`} sx={{ p: 2 }}>
      <Typography variant="body2" color="primary" fontWeight={600}>
        {formatBrewedAt(session.createdAt)}
        {session.brewedBy && ` · brewed by ${session.brewedBy}`}
      </Typography>
      <Typography variant="h6" component="h3">
        {session.beanName}
      </Typography>
      <Typography variant="body2">
        {methodLabel(session.brewingMethod)} · {session.grinderName === null ? 'pre-ground' : `${session.grinderName}, grind ${session.grindSetting}`}
        {session.waterTempCelsius !== null && ` · ${session.waterTempCelsius} °C`}
        {session.brewTimeSeconds !== null && ` · ${formatBrewTime(session.brewTimeSeconds)}`}
      </Typography>
      <Stack direction="row" flexWrap="wrap" useFlexGap spacing={1} sx={{ my: 1 }}>
        {session.inProgress && <Chip label="In progress" color="primary" size="small" />}
        <Chip label={second ? `${first} ${formatRating(session.rating)}` : formatRating(session.rating)} size="small" />
        {second && <Chip label={`${second} ${formatRating(session.secondRating)}`} size="small" />}
        <Chip
          label={`${session.coffeeGrams} g : ${session.waterGrams} g · ${formatRatio(
            session.coffeeGrams,
            session.waterGrams,
            session.coffeeRatio
          )}`}
          size="small"
        />
      </Stack>
      {notesOf(session).map(([label, note]) => (
        <Typography key={label} variant="body2" color="text.secondary">
          {label}: {note}
        </Typography>
      ))}
      {session.inProgress ? (
        <Button href="/brew" variant="contained" sx={{ mt: 1, minHeight: 48 }}>
          Finish this brew
        </Button>
      ) : (
        <Stack direction="row" spacing={1} sx={{ mt: 1 }}>
          <Button href={brewAgainHref(session)} variant="outlined" sx={{ minHeight: 48 }}>
            Brew again ({session.coffeeGrams} g)
          </Button>
          <Button aria-expanded={rating} onClick={() => setRating(!rating)} sx={{ minHeight: 48 }}>
            {rating ? 'Done' : session.rating === null ? 'Rate' : 'Change rating'}
          </Button>
        </Stack>
      )}
      {rating && (
        <Stack spacing={2} sx={{ mt: 2 }}>
          <RatingPicker
            label={first}
            value={session.rating ?? undefined}
            onChange={(value) => onRate(session, { rating: value ?? null })}
          />
          {second && (
            <RatingPicker
              label={second}
              value={session.secondRating ?? undefined}
              onChange={(value) => onRate(session, { secondRating: value ?? null })}
            />
          )}
          <TasteHints
            brew={recipeOf(session)}
            suggestions={session.suggestions}
            onSuggest={(suggestions) => onRate(session, { suggestions })}
          />
        </Stack>
      )}
    </Paper>
  );
};

/**
 * Brewing-session history: find a brew, see which grind suits a bean, rate a
 * brew after tasting it, or brew it again.
 */
export function SessionHistory({ client = coffeeBrewerClient }: SessionHistoryProps) {
  const [form, setForm] = useState<SessionFilterForm>(emptyFilterForm());
  const [showFilters, setShowFilters] = useState(false);
  const [page, setPage] = useState(0);
  const [sessions, setSessions] = useState<SessionListItem[]>([]);
  const [total, setTotal] = useState(0);
  const [beans, setBeans] = useState<CoffeeBean[]>([]);
  const [beanBrews, setBeanBrews] = useState<SessionListItem[]>([]);
  const [household, setHousehold] = useState<Household>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    const load = async () => {
      setLoading(true);
      const response = await client.sessions.list(buildListParams(form, page));
      // A slower, older request must not overwrite a newer one.
      if (current) {
        setError(response.error ?? null);
        setSessions(response.data?.items ?? []);
        setTotal(response.data?.total ?? 0);
        setLoading(false);
      }
    };
    void load();
    return () => {
      current = false;
    };
  }, [client, form, page]);

  useEffect(() => {
    setHousehold(readHousehold());
    void client.beans.list({ limit: 100 }).then((response) => setBeans(response.data?.items ?? []));
  }, [client]);

  useEffect(() => {
    setBeanBrews([]);
    if (form.beanId === '') {
      return undefined;
    }
    let current = true;
    void client.sessions.list({ beanId: form.beanId, limit: 100 }).then((response) => {
      if (current) {
        setBeanBrews(response.data?.items ?? []);
      }
    });
    return () => {
      current = false;
    };
  }, [client, form.beanId]);

  const updateField = <K extends keyof SessionFilterForm>(key: K, value: SessionFilterForm[K]) => {
    // Any filter change resets to the first page so results stay coherent.
    setPage(0);
    setForm((prev) => ({ ...prev, [key]: value }));
  };

  const resetFilters = () => {
    setPage(0);
    setForm(emptyFilterForm());
  };

  const rate = async (session: SessionListItem, ratings: Ratings) => {
    const { waterTempCelsius, brewTimeSeconds, rating, secondRating, tastingNotes, feedback, suggestions } = session;
    const response = await client.sessions.recordResult(session.id, {
      waterTempCelsius,
      brewTimeSeconds,
      rating,
      secondRating,
      tastingNotes,
      feedback,
      suggestions,
      ...ratings,
    });
    setError(response.error ?? null);
    if (!response.error) {
      const apply = (rows: SessionListItem[]) =>
        rows.map((row) => (row.id === session.id ? { ...row, ...ratings } : row));
      setSessions(apply);
      setBeanBrews(apply);
    }
  };

  const filterCount = activeFilterCount(form);

  return (
    <Box>
      <Typography variant="h4" component="h1" gutterBottom color="primary" fontWeight={600}>
        History
      </Typography>

      {beans.length > 0 && (
        <Stack direction="row" flexWrap="wrap" useFlexGap spacing={1} role="group" aria-label="Bean" sx={{ mb: 2 }}>
          {beans.map((bean) => (
            <Chip
              key={bean.id}
              label={bean.name}
              color={bean.id === form.beanId ? 'primary' : 'default'}
              aria-pressed={bean.id === form.beanId}
              onClick={() => updateField('beanId', bean.id === form.beanId ? '' : bean.id)}
              sx={{ height: 44, borderRadius: 22 }}
            />
          ))}
        </Stack>
      )}
      {form.beanId !== '' && <GrindChart sessions={beanBrews} />}

      <Stack direction="row" flexWrap="wrap" useFlexGap spacing={1} role="group" aria-label="When" sx={{ mb: 2 }}>
        {PERIOD_OPTIONS.map(({ value, label }) => (
          <Chip
            key={value}
            label={label}
            color={value === form.period ? 'primary' : 'default'}
            aria-pressed={value === form.period}
            onClick={() => updateField('period', value)}
            sx={{ height: 44, borderRadius: 22 }}
          />
        ))}
        <Button aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
          {filterCount > 0 ? `Filters (${filterCount})` : 'Filters'}
        </Button>
      </Stack>
      {showFilters && <FilterPanel form={form} updateField={updateField} onReset={resetFilters} />}

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {loading && sessions.length === 0 && (
        <Box display="flex" justifyContent="center" py={4}>
          <CircularProgress />
        </Box>
      )}
      {!loading && !error && sessions.length === 0 && (
        <Alert severity="info">
          {isFiltered(form) ? (
            'No brews match these filters.'
          ) : (
            <>
              No brews yet. <Link href="/brew">Start your first one</Link>
            </>
          )}
        </Alert>
      )}
      {sessions.length > 0 && (
        <Stack spacing={2}>
          <Typography variant="body2" color="text.secondary">
            {pageSummary(total, page, sessions.length)}
          </Typography>
          {sessions.map((session) => (
            <SessionCard key={session.id} session={session} household={household} onRate={rate} />
          ))}
          <Stack direction="row" spacing={2} justifyContent="space-between">
            <Button variant="outlined" disabled={!hasPrevPage(page)} onClick={() => setPage(page - 1)}>
              Previous
            </Button>
            <Button variant="outlined" disabled={!hasNextPage(total, page)} onClick={() => setPage(page + 1)}>
              Next
            </Button>
          </Stack>
        </Stack>
      )}
    </Box>
  );
}
