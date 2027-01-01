// Which grind suits this bean: each rated brew as a dot.
'use client';

import { useState } from 'react';
import { Box, Button, Paper, Stack, Typography } from '@mui/material';

import type { SessionListItem } from '@/lib/api/types';
import { grindSeries, MIN_CHART_BREWS } from '@/lib/sessions/history';

const WIDTH = 320;
const HEIGHT = 180;
const LEFT = 28;
const BOTTOM = 24;
const PAD = 12;

/**
 * Grind setting against rating, for one grinder and method at a time because
 * neither compares across them.
 */
export function GrindChart({ sessions }: { sessions: SessionListItem[] }) {
  const [chosen, setChosen] = useState(0);
  const allSeries = grindSeries(sessions);
  // Pre-ground coffee has no grind to compare.
  if (sessions.length > 0 && sessions.every(({ grindSetting }) => grindSetting === null)) {
    return null;
  }
  const series = allSeries[chosen] ?? allSeries[0];

  if (!series || series.points.length < MIN_CHART_BREWS) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
        Rate at least {MIN_CHART_BREWS} brews of this bean on one grinder to see which grind suits it.
      </Typography>
    );
  }

  const grinds = [...new Set(series.points.map(({ grind }) => grind))].sort((a, b) => a - b);
  // Evenly spaced: 4.1 and 4.2 are clicks, not tenths, and would overlap to scale.
  const x = (grind: number) =>
    LEFT + PAD + ((grinds.indexOf(grind) + 1) / (grinds.length + 1)) * (WIDTH - LEFT - 2 * PAD);
  const y = (rating: number) => PAD + ((10 - rating) / 9) * (HEIGHT - BOTTOM - 2 * PAD);
  const { best } = series;

  return (
    <Paper sx={{ p: 2, mb: 2 }}>
      <Typography variant="h6" component="h2">
        Best so far: grind {best.grind}, rated {best.rating.toFixed(1)}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {series.label}, {series.points.length} rated brews
      </Typography>
      {allSeries.length > 1 && (
        <Stack direction="row" flexWrap="wrap" useFlexGap spacing={1} sx={{ mt: 1 }}>
          {allSeries.map(({ label }, index) => (
            <Button
              key={label}
              size="small"
              variant={label === series.label ? 'contained' : 'outlined'}
              aria-pressed={label === series.label}
              onClick={() => setChosen(index)}
            >
              {label}
            </Button>
          ))}
        </Stack>
      )}
      <Box
        component="svg"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        role="img"
        aria-label={series.points.map(({ grind, rating }) => `grind ${grind}: ${rating.toFixed(1)}`).join(', ')}
        sx={{ width: '100%', maxWidth: 560, display: 'block', mt: 1 }}
      >
        {[2, 4, 6, 8, 10].map((rating) => (
          <g key={rating}>
            <line x1={LEFT} x2={WIDTH - PAD} y1={y(rating)} y2={y(rating)} stroke="#E8DCCD" />
            <text x={LEFT - 6} y={y(rating) + 4} fontSize="11" textAnchor="end" fill="#6B4C3A">
              {rating}
            </text>
          </g>
        ))}
        {grinds.map((grind) => (
          <text key={grind} x={x(grind)} y={HEIGHT - 8} fontSize="11" textAnchor="middle" fill="#6B4C3A">
            {grind}
          </text>
        ))}
        {series.points.map(({ id, grind, rating }) => (
          <circle key={id} cx={x(grind)} cy={y(rating)} r="5" fill="#8B4513" fillOpacity="0.6" />
        ))}
        <circle cx={x(best.grind)} cy={y(best.rating)} r="9" fill="none" stroke="#2C1810" strokeWidth="2" />
      </Box>
      <Typography variant="caption" color="text.secondary">
        Across: grind setting. Up: rating out of 10.
      </Typography>
    </Paper>
  );
}
