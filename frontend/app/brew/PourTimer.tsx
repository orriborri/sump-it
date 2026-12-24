// Times the pour from the moment the brew was started.
'use client';

import { useEffect, useState } from 'react';
import { Box, Button, Stack, Typography } from '@mui/material';

import { formatBrewTime } from '@/lib/format';
import { RangeBar } from './RangeBar';

/** Props for {@link PourTimer}. */
interface PourTimerProps {
  /** Epoch milliseconds at which the pour began. */
  startedAt: number;
  /** The recorded brew time; while it is set the clock is stopped. */
  seconds: number | undefined;
  /** The method's accepted brew time, when known. */
  window?: { min: number; max: number };
  /** Records the elapsed seconds, or clears them when the pour restarts. */
  onRecord: (seconds: number | undefined) => void;
  /** Begins timing again from now. */
  onRestart: () => void;
}

/** Keeps the screen on for as long as `active`, where the browser allows it. */
function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) {
      return undefined;
    }
    const lock = navigator.wakeLock.request('screen').catch(() => null);
    return () => {
      void lock.then((sentinel) => sentinel?.release());
    };
  }, [active]);
}

/** A running clock with one large Stop button. */
export function PourTimer({ startedAt, seconds, window: accepted, onRecord, onRestart }: PourTimerProps) {
  const [now, setNow] = useState(() => Date.now());
  const running = seconds === undefined;
  // Derived from the clock, so a locked or reloaded phone does not lose time.
  const elapsed = Math.max(0, Math.floor((now - startedAt) / 1000));
  const shown = seconds ?? elapsed;
  useWakeLock(running);

  useEffect(() => {
    if (!running) {
      return undefined;
    }
    const tick = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(tick);
  }, [running]);

  return (
    <Box sx={{ p: 2, border: 2, borderColor: 'primary.main', borderRadius: 2 }}>
      <Typography role="timer" aria-label="Brew time" sx={{ fontSize: '3.5rem', textAlign: 'center', lineHeight: 1.2 }}>
        {formatBrewTime(shown)}
      </Typography>
      {accepted && <RangeBar value={shown} min={accepted.min} max={accepted.max} format={formatBrewTime} />}
      <Stack direction="row" spacing={2} sx={{ mt: 2 }}>
        {running && (
          <Button
            fullWidth
            variant="contained"
            sx={{ minHeight: 64 }}
            onClick={() => onRecord(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)))}
          >
            Stop
          </Button>
        )}
        <Button
          fullWidth={!running}
          variant="outlined"
          sx={{ minHeight: 64 }}
          onClick={() => {
            onRecord(undefined);
            onRestart();
          }}
        >
          Restart
        </Button>
      </Stack>
    </Box>
  );
}
