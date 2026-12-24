// Text for screen readers only, spoken when it changes.
'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';

/** A polite live region that takes up no space on screen. */
export function SpokenStatus({ children }: { children: ReactNode }) {
  return (
    <Box
      role="status"
      // Pixel strings: MUI reads a bare 1 as 100%.
      sx={{ position: 'absolute', width: '1px', height: '1px', overflow: 'hidden', clip: 'rect(0 0 0 0)' }}
    >
      {children}
    </Box>
  );
}
