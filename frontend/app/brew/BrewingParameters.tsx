// Brewing Parameters step: dose, ratio, water, grind and temperature, each
// shown against the limits of the chosen method and the last brew of the bean.
// All pure logic lives in `lib/brew/recipe.ts`.
'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, Chip, InputAdornment, Stack, TextField, Typography } from '@mui/material';

import type { Grinder, MethodRecipe } from '@/lib/api/types';
import {
  changesSince,
  clampGrindSetting,
  describeDial,
  liveCoffeeRatio,
  parseNumber,
  parseOptionalNumber,
  ratioChoices,
  turnDial,
  waterFor,
  withCoffee,
  type BrewFormData,
  type Recipe,
} from '@/lib/brew/recipe';
import { SpokenStatus } from '@/app/shared/SpokenStatus';
import { RangeBar } from './RangeBar';

/** Props for {@link BrewingParameters}. */
interface BrewingParametersProps {
  /** The current brew form data. */
  formData: BrewFormData;
  /** Applies a partial update to the parent brew form. */
  updateFormData: (updates: Partial<BrewFormData>) => void;
  /** The method's limits, when they could be loaded. */
  limits?: MethodRecipe;
  /** The selected grinder, used to bound the grind setting. */
  selectedGrinder?: Grinder;
  /** The last brew of this bean, to compare with. */
  lastBrew?: Recipe;
  /** What was noted to try after that brew. */
  advice?: string | null;
}

/** Props for {@link StepperField}. */
interface StepperFieldProps {
  id: string;
  label: string;
  value: number;
  unit?: string;
  helperText?: string;
  /** The next value up or down; one whole unit unless given. */
  nudge?: (by: 1 | -1) => number;
  onChange: (value: number) => void;
  onBlur?: () => void;
}

/** A number that can be typed, or nudged with large buttons. */
const StepperField: React.FC<StepperFieldProps> = ({
  id,
  label,
  value,
  unit,
  helperText,
  nudge = (by) => Math.max(0, value + by),
  onChange,
  onBlur,
}) => (
  <Box>
    <Stack direction="row" spacing={1}>
      <Button
        variant="outlined"
        aria-label={`Less ${label.toLowerCase()}`}
        onClick={() => onChange(nudge(-1))}
        sx={{ minWidth: 56, minHeight: 56 }}
      >
        −
      </Button>
      <TextField
        id={id}
        label={label}
        type="number"
        fullWidth
        value={value}
        inputProps={{ 'aria-describedby': `${id}-help` }}
        onChange={(e) => onChange(parseNumber(e.target.value))}
        onBlur={onBlur}
        InputProps={unit ? { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> } : undefined}
      />
      <Button
        variant="outlined"
        aria-label={`More ${label.toLowerCase()}`}
        onClick={() => onChange(nudge(1))}
        sx={{ minWidth: 56, minHeight: 56 }}
      >
        +
      </Button>
    </Stack>
    <Typography id={`${id}-help`} variant="caption" color="text.secondary">
      {helperText}
    </Typography>
  </Box>
);

const grams = (value: number) => `${value} g`;
const degrees = (value: number) => `${value} °C`;
const asRatio = (value: number) => `1:${value}`;

/** The amounts to brew with. */
export function BrewingParameters({
  formData,
  updateFormData,
  limits,
  selectedGrinder,
  lastBrew,
  advice,
}: BrewingParametersProps) {
  const { grindSetting: grind } = formData;
  const ratio = liveCoffeeRatio(formData.coffeeGrams, formData.waterGrams);
  // Spoken when a field is left, not on every keystroke.
  const [spokenRatio, setSpokenRatio] = useState('');
  const speakRatio = () => setSpokenRatio(`Ratio ${ratio}`);
  const ratios = limits ? ratioChoices(limits.ratio) : [];
  const changes = lastBrew ? changesSince(lastBrew, formData) : [];

  /** `Last: 22` under a field, when there is a last brew. */
  const last = (key: 'coffeeGrams' | 'waterGrams' | 'grindSetting') =>
    lastBrew ? `Last: ${lastBrew[key]}` : undefined;

  return (
    <Stack spacing={3}>
      {advice && (
        <Alert severity="info" sx={{ whiteSpace: 'pre-line' }}>
          You noted last time: {advice}
        </Alert>
      )}
      <Box>
        <StepperField
          id="coffee-input"
          label="Coffee"
          unit="g"
          value={formData.coffeeGrams}
          helperText={last('coffeeGrams')}
          onChange={(value) => updateFormData(withCoffee(formData, value, ratios))}
          onBlur={speakRatio}
        />
        {limits && <RangeBar value={formData.coffeeGrams} {...limits.coffeeGrams} format={grams} />}
      </Box>

      <Box>
        <TextField
          id="water-input"
          label="Water"
          type="number"
          fullWidth
          value={formData.waterGrams}
          helperText={last('waterGrams')}
          onChange={(e) => updateFormData({ waterGrams: parseNumber(e.target.value) })}
          onBlur={speakRatio}
          InputProps={{ endAdornment: <InputAdornment position="end">g</InputAdornment> }}
        />
        {limits && <RangeBar value={formData.waterGrams} {...limits.waterGrams} format={grams} />}
      </Box>

      <Box sx={{ p: 2, bgcolor: '#F5F0EA', borderRadius: 1 }}>
        <Typography variant="subtitle2" color="primary">
          Coffee ratio
        </Typography>
        <Typography variant="h5" component="p" data-testid="coffee-ratio" fontWeight={600}>
          {ratio}
        </Typography>
        <SpokenStatus>{spokenRatio}</SpokenStatus>
        {limits && formData.coffeeGrams > 0 && (
          <RangeBar
            value={formData.waterGrams / formData.coffeeGrams}
            {...limits.ratio}
            format={asRatio}
          />
        )}
        <Stack direction="row" flexWrap="wrap" useFlexGap spacing={1} sx={{ mt: 1 }}>
          {ratios.map((choice) => {
            const water = waterFor(formData.coffeeGrams, choice);
            const chosen = water === formData.waterGrams;
            return (
              <Chip
                key={choice}
                label={asRatio(choice)}
                color={chosen ? 'primary' : 'default'}
                aria-pressed={chosen}
                onClick={() => updateFormData({ waterGrams: water })}
                sx={{ height: 44, borderRadius: 22 }}
              />
            );
          })}
        </Stack>
      </Box>

      {grind !== null && (
        <StepperField
          id="grind-input"
          label="Grind setting"
          value={grind}
          helperText={[
            last('grindSetting'),
            selectedGrinder &&
              `${selectedGrinder.brand} ${selectedGrinder.model} goes ${describeDial(selectedGrinder)}`,
          ]
            .filter(Boolean)
            .join(' · ')}
          nudge={(by) => turnDial(grind, by, selectedGrinder)}
          onChange={(grindSetting) => updateFormData({ grindSetting })}
          // Clamped on leaving the field: clamping while typing blocks "12" on a
          // grinder that starts at 5.
          onBlur={() => updateFormData({ grindSetting: clampGrindSetting(grind, selectedGrinder) })}
        />
      )}

      <Box>
        <TextField
          id="temperature-input"
          label="Water temperature"
          type="number"
          fullWidth
          value={formData.waterTempCelsius ?? ''}
          onChange={(e) => updateFormData({ waterTempCelsius: parseOptionalNumber(e.target.value) })}
          InputProps={{ endAdornment: <InputAdornment position="end">°C</InputAdornment> }}
        />
        {limits && formData.waterTempCelsius !== undefined && (
          <RangeBar value={formData.waterTempCelsius} {...limits.waterTempCelsius} format={degrees} />
        )}
      </Box>

      {lastBrew && (
        <Alert severity="info">
          {changes.length === 0 ? 'Same as last time.' : `Changed since last time: ${changes.join(', ')}`}
          {changes.length > 1 && '. Changing one thing at a time makes it easier to tell what helped.'}
        </Alert>
      )}
    </Stack>
  );
}
