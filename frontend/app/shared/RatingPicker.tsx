// Tap-to-rate control: whole points in a grid, plus a half-point toggle.
'use client';

import { Box, Button, Stack, Typography } from '@mui/material';

/** Props for {@link RatingPicker}. */
interface RatingPickerProps {
  /** Names the group, e.g. `Rating` or `Sam`. */
  label: string;
  /** The current rating, if any. */
  value: number | undefined;
  /** Receives the new rating, or `undefined` when it is cleared. */
  onChange: (rating: number | undefined) => void;
}

const POINTS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

/** Rates from 1 to 10 in half points. Tapping the chosen point clears it. */
export function RatingPicker({ label, value, onChange }: RatingPickerProps) {
  const whole = value === undefined ? undefined : Math.floor(value);
  const half = value !== undefined && value !== whole;
  return (
    <Box role="group" aria-label={label}>
      <Typography variant="subtitle2" gutterBottom>
        {label}: {value === undefined ? 'not rated' : `${value.toFixed(1)} / 10`}
      </Typography>
      <Box sx={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 1 }}>
        {POINTS.map((point) => (
          <Button
            key={point}
            variant={point === whole ? 'contained' : 'outlined'}
            aria-pressed={point === whole}
            aria-label={`${label} ${point}`}
            onClick={() => onChange(point === whole ? undefined : point)}
            sx={{ minWidth: 0, minHeight: 48 }}
          >
            {point}
          </Button>
        ))}
      </Box>
      <Stack direction="row" sx={{ mt: 1 }}>
        <Button
          variant={half ? 'contained' : 'outlined'}
          aria-pressed={half}
          aria-label={`${label} add half a point`}
          disabled={whole === undefined || whole === 10}
          onClick={() => onChange((whole as number) + (half ? 0 : 0.5))}
          sx={{ minHeight: 48 }}
        >
          +½
        </Button>
      </Stack>
    </Box>
  );
}
