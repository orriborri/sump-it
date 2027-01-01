// Brew & Rate step: time the pour, then record how it turned out. Everything
// here is optional; a brew can also be rated later from its history card.
'use client';

import { InputAdornment, Stack, TextField, Typography } from '@mui/material';

import { RatingPicker } from '@/app/shared/RatingPicker';
import { TasteHints } from '@/app/shared/TasteHints';
import type { Grinder, MethodRecipe } from '@/lib/api/types';
import { parseOptionalNumber, type BrewFormData } from '@/lib/brew/recipe';
import type { Household } from '@/lib/household/names';
import { PourTimer } from './PourTimer';

/** Props for {@link BrewFeedback}. */
interface BrewFeedbackProps {
  /** The current brew form data. */
  formData: BrewFormData;
  /** Applies a partial update to the parent brew form. */
  updateFormData: (updates: Partial<BrewFormData>) => void;
  /** Epoch milliseconds at which the pour began. */
  startedAt: number;
  /** Begins timing again from now. */
  onRestart: () => void;
  /** The method's limits, when they could be loaded. */
  limits?: MethodRecipe;
  /** The grinder used, when there is one. */
  grinder?: Grinder;
  /** With two names, each person gets a rating. */
  household: Household;
}

const NOTES = [
  { key: 'tastingNotes', label: 'Tasting notes' },
  { key: 'feedback', label: 'What went well or badly' },
  { key: 'suggestions', label: 'What to try next time' },
] as const;

/** The timer, ratings and notes for a brew that has been started. */
export function BrewFeedback({
  formData,
  updateFormData,
  startedAt,
  onRestart,
  limits,
  grinder,
  household,
}: BrewFeedbackProps) {
  const [first = 'Rating', second] = household.length === 2 ? household : [];
  return (
    <Stack spacing={3}>
      <PourTimer
        startedAt={startedAt}
        seconds={formData.brewTimeSeconds}
        window={limits?.brewTimeSeconds}
        onRecord={(brewTimeSeconds) => updateFormData({ brewTimeSeconds })}
        onRestart={onRestart}
      />
      <TextField
        label="Brew time in seconds"
        type="number"
        value={formData.brewTimeSeconds ?? ''}
        onChange={(e) => updateFormData({ brewTimeSeconds: parseOptionalNumber(e.target.value) })}
        InputProps={{ endAdornment: <InputAdornment position="end">s</InputAdornment> }}
      />
      <Typography variant="body2" color="text.secondary">
        Not tasted it yet? Save now and rate it later in History.
      </Typography>
      <RatingPicker label={first} value={formData.rating} onChange={(rating) => updateFormData({ rating })} />
      {second && (
        <RatingPicker
          label={second}
          value={formData.secondRating}
          onChange={(secondRating) => updateFormData({ secondRating })}
        />
      )}
      <TasteHints
        brew={formData}
        grinder={grinder}
        limits={limits}
        suggestions={formData.suggestions}
        onSuggest={(suggestions) => updateFormData({ suggestions })}
      />
      {NOTES.map(({ key, label }) => (
        <TextField
          key={key}
          label={label}
          multiline
          minRows={2}
          value={formData[key] ?? ''}
          onChange={(e) => updateFormData({ [key]: e.target.value })}
        />
      ))}
    </Stack>
  );
}
