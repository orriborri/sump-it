// Shortcuts above the brew form: resume an open brew, or repeat the last one.
'use client';

import { Button, Paper, Stack, Typography } from '@mui/material';

import type { ActiveBean, SessionListItem } from '@/lib/api/types';
import { describeAmounts } from '@/lib/brew/recipe';
import { methodLabel } from '@/lib/sessions/history';

/** A brew that was started but not saved, for example before a reload. */
export function ResumeCard({
  brew,
  busy,
  onFinish,
  onDiscard,
}: {
  brew: SessionListItem;
  busy: boolean;
  onFinish: () => void;
  onDiscard: () => void;
}) {
  return (
    <Paper sx={{ p: 2, mt: 2, border: 2, borderColor: 'primary.main' }}>
      <Typography variant="overline">Brew in progress</Typography>
      <Typography fontWeight={600}>
        {brew.beanName} · {methodLabel(brew.brewingMethod)}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        {describeAmounts(brew)}
      </Typography>
      <Stack direction="row" spacing={2} sx={{ mt: 1.5 }}>
        <Button variant="contained" onClick={onFinish} disabled={busy} sx={{ minHeight: 48 }}>
          Finish brew
        </Button>
        <Button color="error" onClick={onDiscard} disabled={busy} sx={{ minHeight: 48 }}>
          Discard
        </Button>
      </Stack>
    </Paper>
  );
}

/** The most recent brew that can be made again. */
export function RepeatCard({ bean, onRepeat }: { bean: ActiveBean; onRepeat: () => void }) {
  const brew = bean.lastBrew;
  return (
    brew && (
      <Paper sx={{ p: 2, mt: 2 }}>
        <Typography variant="overline">Last brew</Typography>
        <Typography fontWeight={600}>
          {bean.name} · {methodLabel(brew.brewingMethod)}
          {brew.rating !== null && ` · ${brew.rating.toFixed(1)}`}
        </Typography>
        <Typography variant="body2" color="text.secondary">
          {describeAmounts(brew)}
        </Typography>
        <Button variant="outlined" onClick={onRepeat} sx={{ mt: 1.5, minHeight: 48 }}>
          Repeat this brew
        </Button>
      </Paper>
    )
  );
}
