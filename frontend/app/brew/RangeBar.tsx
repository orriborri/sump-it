// Shows where a value sits against the range its brewing method accepts.
'use client';

import { Box, Typography } from '@mui/material';

/** Props for {@link RangeBar}. */
interface RangeBarProps {
  value: number;
  min: number;
  max: number;
  /** Formats a number for the caption. */
  format: (value: number) => string;
}

/** Brown is the accepted range; the tick turns red and says so outside it. */
export function RangeBar({ value, min, max, format }: RangeBarProps) {
  const margin = (max - min) * 0.25;
  const from = min - margin;
  /** Position on the track, kept inside it. */
  const percent = (at: number) => Math.min(100, Math.max(0, ((at - from) / (max - min + 2 * margin)) * 100));
  const verdict = value < min ? 'too low' : value > max ? 'too high' : null;
  return (
    <Box sx={{ mt: 0.5 }}>
      <Box
        aria-hidden
        sx={{ position: 'relative', height: 12, borderRadius: 6, bgcolor: '#EFE3D6', overflow: 'hidden' }}
      >
        <Box
          sx={{
            position: 'absolute',
            height: '100%',
            left: `${percent(min)}%`,
            width: `${percent(max) - percent(min)}%`,
            bgcolor: '#C9A27E',
          }}
        />
        <Box
          sx={{
            position: 'absolute',
            height: '100%',
            width: 4,
            left: `calc(${percent(value)}% - 2px)`,
            bgcolor: verdict ? 'error.main' : '#2C1810',
          }}
        />
      </Box>
      <Typography variant="caption" color={verdict ? 'error' : 'text.secondary'}>
        {verdict && `${verdict}: `}
        {format(min)} to {format(max)}
      </Typography>
    </Box>
  );
}
