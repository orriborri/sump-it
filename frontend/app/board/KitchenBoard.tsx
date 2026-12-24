// Read-only board for a wall tablet: the brew in progress, legible from across
// the room. The phone stays the only input.
'use client';

import { useEffect, useState } from 'react';
import { Box, Typography } from '@mui/material';

import type { SessionListItem } from '@/lib/api/types';
import { formatBrewTime } from '@/lib/format';
import { methodLabel } from '@/lib/sessions/history';
import { coffeeBrewerClient } from '@/lib/trpc/client';

/** Props for {@link KitchenBoard}. */
interface KitchenBoardProps {
  client?: Pick<typeof coffeeBrewerClient.sessions, 'list'>;
}

/** How often to look for a new or finished brew. */
export const POLL_MS = 5000;

/** One very large figure. */
function Figure({ label, value }: { label: string; value: string | number }) {
  return (
    <Box sx={{ bgcolor: 'background.paper', borderRadius: 3, p: 3 }}>
      <Typography sx={{ fontSize: '1.5rem', color: 'secondary.main' }}>{label}</Typography>
      <Typography sx={{ fontSize: 'clamp(4rem, 11vw, 10rem)', fontWeight: 700, lineHeight: 1.1 }}>{value}</Typography>
    </Box>
  );
}

/** The newest brew in progress, or a note that there is none. */
export function KitchenBoard({ client = coffeeBrewerClient.sessions }: KitchenBoardProps) {
  const [brew, setBrew] = useState<SessionListItem | null>(null);
  const [offline, setOffline] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const poll = async () => {
      const response = await client.list({ inProgress: true, limit: 1 });
      setOffline(response.error !== undefined);
      if (!response.error) {
        setBrew(response.data?.items[0] ?? null);
      }
    };
    void poll();
    const polling = setInterval(() => void poll(), POLL_MS);
    const ticking = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearInterval(polling);
      clearInterval(ticking);
    };
  }, [client]);

  return (
    <Box component="main" sx={{ minHeight: '100vh', p: { xs: 2, md: 5 } }}>
      {offline && <Typography color="error">Can’t reach the brewing service. Showing the last known brew.</Typography>}
      {brew ? (
        <>
          <Typography component="h1" sx={{ fontSize: 'clamp(1.75rem, 4vw, 3.5rem)', fontWeight: 700, mb: 3 }}>
            {brew.beanName} · {methodLabel(brew.brewingMethod)}
          </Typography>
          <Box sx={{ display: 'grid', gap: 3, gridTemplateColumns: { xs: '1fr', md: '1fr 1fr' } }}>
            <Figure
              label="Time"
              value={formatBrewTime(Math.max(0, Math.floor((now - Date.parse(brew.createdAt)) / 1000)))}
            />
            <Figure label="Water" value={`${brew.waterGrams} g`} />
            <Figure label="Coffee" value={`${brew.coffeeGrams} g`} />
            {brew.grindSetting !== null && <Figure label={`Grind, ${brew.grinderName}`} value={brew.grindSetting} />}
          </Box>
        </>
      ) : (
        <Typography component="h1" sx={{ fontSize: 'clamp(2rem, 7vw, 6rem)', fontWeight: 700, mt: '25vh', textAlign: 'center' }}>
          Ready for the next brew
        </Typography>
      )}
    </Box>
  );
}
