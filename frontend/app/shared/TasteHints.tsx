// What to change when the coffee is sour or bitter. A tapped hint is kept as
// the note for next time.
'use client';

import { useState } from 'react';
import { Box, Button, Chip, Stack, Typography } from '@mui/material';

import type { Grinder, MethodRecipe } from '@/lib/api/types';
import { tasteHints, type Recipe, type Taste } from '@/lib/brew/recipe';

/** Props for {@link TasteHints}. */
interface TasteHintsProps {
  brew: Pick<Recipe, 'grindSetting' | 'waterTempCelsius'>;
  /** With the grinder, the hint names the setting to use. */
  grinder?: Grinder;
  limits?: MethodRecipe;
  /** The note for next time so far. */
  suggestions?: string | null;
  onSuggest: (suggestions: string) => void;
}

const TASTES: { taste: Taste; label: string; cause: string }[] = [
  { taste: 'sour', label: 'Too sour', cause: 'Sour coffee usually had too little taken out of it.' },
  { taste: 'bitter', label: 'Too bitter', cause: 'Bitter coffee usually had too much taken out of it.' },
];

export function TasteHints({ brew, grinder, limits, suggestions, onSuggest }: TasteHintsProps) {
  const [taste, setTaste] = useState<Taste | null>(null);
  const noted = suggestions ?? '';
  return (
    <Box>
      <Stack direction="row" spacing={1} role="group" aria-label="Taste">
        {TASTES.map((option) => (
          <Chip
            key={option.taste}
            label={option.label}
            color={option.taste === taste ? 'primary' : 'default'}
            aria-pressed={option.taste === taste}
            onClick={() => setTaste(option.taste === taste ? null : option.taste)}
            sx={{ height: 44, borderRadius: 22 }}
          />
        ))}
      </Stack>
      {TASTES.filter((option) => option.taste === taste).map((option) => (
        <Box key={option.taste} sx={{ mt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            {option.cause} Change one thing next time, starting from the top. Tap one to note it.
          </Typography>
          <Stack alignItems="flex-start">
            {tasteHints(option.taste, brew, grinder, limits).map((hint) => (
              <Button
                key={hint}
                disabled={noted.includes(hint)}
                onClick={() => onSuggest([noted.trim(), hint].filter(Boolean).join('\n'))}
                sx={{ minHeight: 44, textAlign: 'left', textTransform: 'none' }}
              >
                {noted.includes(hint) ? `Noted: ${hint}` : hint}
              </Button>
            ))}
          </Stack>
        </Box>
      ))}
    </Box>
  );
}
