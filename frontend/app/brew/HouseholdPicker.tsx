// Who is brewing, for a household that shares the coffee. No accounts.
'use client';

import { useState } from 'react';
import { Button, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material';

import type { Household } from '@/lib/household/names';

/** Props for {@link HouseholdPicker}. */
interface HouseholdPickerProps {
  household: Household;
  /** Stores new names. */
  onNames: (names: string[]) => void;
  brewedBy: string | undefined;
  onBrewedBy: (name: string) => void;
}

/** A "Brewed by" switch for two people, or an offer to add names. */
export function HouseholdPicker({ household, onNames, brewedBy, onBrewedBy }: HouseholdPickerProps) {
  const [draft, setDraft] = useState<string[] | null>(null);

  if (draft) {
    return (
      <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1} sx={{ mb: 3 }}>
        {['First person', 'Second person'].map((label, index) => (
          <TextField
            key={label}
            label={label}
            size="small"
            value={draft[index]}
            inputProps={{ maxLength: 50 }}
            onChange={(e) => setDraft(draft.map((name, at) => (at === index ? e.target.value : name)))}
          />
        ))}
        <Button
          variant="contained"
          onClick={() => {
            onNames(draft);
            setDraft(null);
          }}
        >
          Save names
        </Button>
      </Stack>
    );
  }

  const edit = () => setDraft([household[0] ?? '', household[1] ?? '']);
  if (household.length < 2) {
    return (
      <Button size="small" onClick={edit} sx={{ mb: 2 }}>
        Two coffee drinkers? Add names
      </Button>
    );
  }
  return (
    <Stack direction="row" alignItems="center" flexWrap="wrap" useFlexGap spacing={1} sx={{ mb: 3 }}>
      <Typography id="brewed-by">Brewed by</Typography>
      <ToggleButtonGroup exclusive color="primary" aria-labelledby="brewed-by" value={brewedBy ?? null}>
        {household.map((name) => (
          <ToggleButton key={name} value={name} onClick={() => onBrewedBy(name)} sx={{ minHeight: 44 }}>
            {name}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <Button size="small" onClick={edit}>
        Change names
      </Button>
    </Stack>
  );
}
