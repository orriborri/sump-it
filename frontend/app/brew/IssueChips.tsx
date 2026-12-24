// Lists what stops the brew, and takes the user to the field that fixes it.
'use client';

import { Alert, Chip, Stack } from '@mui/material';

import type { BrewIssue } from '@/lib/brew/recipe';

/** Move to a field; a dropdown is opened as well. */
function goTo(fieldId: string) {
  const field = document.getElementById(fieldId);
  field?.focus();
  if (field?.getAttribute('role') === 'combobox') {
    field.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
  }
}

/** One chip per issue; renders nothing when there are none. */
export function IssueChips({ issues }: { issues: BrewIssue[] }) {
  if (issues.length === 0) {
    return null;
  }
  return (
    <Alert severity="info" sx={{ mb: 2 }}>
      Still needed:
      <Stack direction="row" flexWrap="wrap" useFlexGap spacing={1} sx={{ mt: 1 }}>
        {issues.map(({ fieldId, label, detail }) => (
          <Chip
            key={label}
            label={detail ? `${label}: ${detail}` : label}
            color={detail ? 'error' : 'primary'}
            variant="outlined"
            onClick={() => goTo(fieldId)}
            sx={{ height: 44, borderRadius: 22 }}
          />
        ))}
      </Stack>
    </Alert>
  );
}
