// Bean Selector Component
// From sump-it: Equipment selection step
'use client';

import React from 'react';
import {
  Box,
  Typography,
  FormControl,
  InputLabel,
  Select,
  MenuItem,
  SelectChangeEvent,
  CircularProgress,
  Grid2,
  Chip,
  Alert,
  Link,
} from '@mui/material';
import { brewsLeft, brewsLeftLabel, parseBrewingMethod, type BrewFormData } from '@/lib/brew/recipe';
import { BREWING_METHODS } from '@/lib/brewing-methods';
import { isFresh } from '@/lib/beans/inventory';
import type { ActiveBean, Grinder } from '@/lib/api/types';

type Bean = ActiveBean;

/** Props for {@link BeanSelector}. */
interface BeanSelectorProps {
  /** The equipment selections currently held in the brew form. */
  formData: {
    beanId: string;
    grinderId: string;
    brewingMethod: BrewFormData['brewingMethod'];
  };
  /** Applies a partial update to the parent brew form. */
  updateFormData: (updates: Partial<BrewFormData>) => void;
  /** Available coffee beans to choose from. */
  beans: Bean[];
  /** Available grinders to choose from. */
  grinders: Grinder[];
  /** Whether the equipment data is still loading. */
  isLoading: boolean;
}

/** The two-line label rendered inside a bean dropdown option. */
const BeanOptionLabel: React.FC<{ bean: Bean }> = ({ bean }) => (
  <Box>
    <Typography variant="body1">{bean.name}</Typography>
    <Typography variant="caption" color="text.secondary" whiteSpace="normal">
      {bean.origin}
      {bean.roastDate && ` • ${new Date(bean.roastDate).toLocaleDateString()}`}
      {bean.remainingGrams !== null && ` • ${bean.remainingGrams} g left`}
      {brewsLeftLabel(bean) && ` • ${brewsLeftLabel(bean)}`}
    </Typography>
  </Box>
);

/** The two-line label rendered inside a grinder dropdown option. */
const GrinderOptionLabel: React.FC<{ grinder: Grinder }> = ({ grinder }) => (
  <Box>
    <Typography variant="body1">{grinder.brand} {grinder.model}</Typography>
    <Typography variant="caption" color="text.secondary">
      {grinder.grinderType} • Settings: {grinder.minSetting}-{grinder.maxSetting}
    </Typography>
  </Box>
);

/** The bean `<Select>` dropdown with one option per bean. */
const BeanDropdown: React.FC<{
  beans: Bean[];
  beanId: string;
  onChange: (event: SelectChangeEvent) => void;
}> = ({ beans, beanId, onChange }) => (
  <Select
    labelId="bean-select-label"
    id="bean-select"
    value={beanId}
    label="Coffee Bean"
    onChange={onChange}
    disabled={beans.length === 0}
  >
    {beans.map(bean => (
      <MenuItem key={bean.id} value={bean.id}>
        <BeanOptionLabel bean={bean} />
      </MenuItem>
    ))}
  </Select>
);

/** The grinder `<Select>` dropdown with one option per grinder. */
const GrinderDropdown: React.FC<{
  grinders: Grinder[];
  grinderId: string;
  onChange: (event: SelectChangeEvent) => void;
}> = ({ grinders, grinderId, onChange }) => (
  <Select
    labelId="grinder-select-label"
    id="grinder-select"
    value={grinderId}
    label="Grinder"
    onChange={onChange}
    disabled={grinders.length === 0}
  >
    {grinders.map(grinder => (
      <MenuItem key={grinder.id} value={grinder.id}>
        <GrinderOptionLabel grinder={grinder} />
      </MenuItem>
    ))}
  </Select>
);

/** The brewing-method `<Select>` dropdown with one option per method. */
const MethodDropdown: React.FC<{
  brewingMethod: BrewFormData['brewingMethod'];
  onChange: (event: SelectChangeEvent) => void;
}> = ({ brewingMethod, onChange }) => (
  <Select
    labelId="method-select-label"
    id="method-select"
    value={brewingMethod}
    label="Brewing Method"
    onChange={onChange}
  >
    {BREWING_METHODS.map(method => (
      <MenuItem key={method.value} value={method.value}>
        {method.label}
      </MenuItem>
    ))}
  </Select>
);

/** Props for {@link BeanSelectColumn}. */
interface BeanSelectColumnProps {
  /** Beans available for selection. */
  beans: Bean[];
  /** The currently selected bean id. */
  beanId: string;
  /** The currently selected bean, if any. */
  selectedBean?: Bean;
  /** Handles a change of the selected bean. */
  onChange: (event: SelectChangeEvent) => void;
}

/** The coffee-bean selection column: the dropdown plus freshness chips. */
const BeanSelectColumn: React.FC<BeanSelectColumnProps> = ({
  beans,
  beanId,
  selectedBean,
  onChange,
}) => (
  <Grid2 size={{ xs: 12, md: 4 }}>
    <FormControl fullWidth>
      <InputLabel id="bean-select-label">Coffee Bean</InputLabel>
      <BeanDropdown beans={beans} beanId={beanId} onChange={onChange} />
      {beans.length === 0 && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          No beans yet. <Link href="/beans">Add your first bag</Link>
        </Alert>
      )}
    </FormControl>

    {selectedBean && (
      <Box sx={{ mt: 2 }}>
        {selectedBean.roastDate && (
          <Chip
            label={isFresh(selectedBean.roastDate, new Date()) ? 'Fresh beans' : 'Aged beans'}
            color={isFresh(selectedBean.roastDate, new Date()) ? 'success' : 'default'}
            size="small"
            sx={{ mr: 1 }}
          />
        )}
        {brewsLeftLabel(selectedBean) && (
          <Chip
            label={brewsLeftLabel(selectedBean)}
            color={brewsLeft(selectedBean) === 0 ? 'error' : 'default'}
            size="small"
          />
        )}
      </Box>
    )}
  </Grid2>
);

/** Props for {@link GrinderSelectColumn}. */
interface GrinderSelectColumnProps {
  /** Grinders available for selection. */
  grinders: Grinder[];
  /** The currently selected grinder id. */
  grinderId: string;
  /** Handles a change of the selected grinder. */
  onChange: (event: SelectChangeEvent) => void;
}

/** The grinder selection column: the dropdown plus a link to manage them. */
const GrinderSelectColumn: React.FC<GrinderSelectColumnProps> = ({
  grinders,
  grinderId,
  onChange,
}) => (
  <Grid2 size={{ xs: 12, md: 4 }}>
    <FormControl fullWidth>
      <InputLabel id="grinder-select-label">Grinder</InputLabel>
      <GrinderDropdown grinders={grinders} grinderId={grinderId} onChange={onChange} />
      {grinders.length === 0 && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          No grinders yet. <Link href="/grinders">Add your grinder</Link>
        </Alert>
      )}
    </FormControl>
    {grinders.length > 0 && (
      <Link href="/grinders" variant="body2" sx={{ display: 'inline-block', mt: 1 }}>
        Manage grinders
      </Link>
    )}
  </Grid2>
);

/** Props for {@link MethodSelectColumn}. */
interface MethodSelectColumnProps {
  /** The currently selected brewing method. */
  brewingMethod: BrewFormData['brewingMethod'];
  /** Handles a change of the selected brewing method. */
  onChange: (event: SelectChangeEvent) => void;
}

/** The brewing-method selection column: the method dropdown. */
const MethodSelectColumn: React.FC<MethodSelectColumnProps> = ({ brewingMethod, onChange }) => (
  <Grid2 size={{ xs: 12, md: 4 }}>
    <FormControl fullWidth>
      <InputLabel id="method-select-label">Brewing Method</InputLabel>
      <MethodDropdown brewingMethod={brewingMethod} onChange={onChange} />
    </FormControl>
  </Grid2>
);

/**
 * The equipment-selection step of the brew workflow. Lets the user pick a
 * coffee bean, a grinder and a brewing method, and shows how
 * fresh the bean is and how many brews are left in the bag.
 */
export function BeanSelector({
  formData,
  updateFormData,
  beans,
  grinders,
  isLoading,
}: BeanSelectorProps) {
  /** Store the selected coffee bean in the brew form. */
  const handleBeanChange = (event: SelectChangeEvent) => {
    updateFormData({ beanId: event.target.value });
  };

  /** Store the selected grinder in the brew form. */
  const handleGrinderChange = (event: SelectChangeEvent) => {
    updateFormData({ grinderId: event.target.value });
  };

  /** Resolve the select value to a supported method before updating the form. */
  const handleMethodChange = (event: SelectChangeEvent) => {
    updateFormData({ brewingMethod: parseBrewingMethod(event.target.value) });
  };

  const selectedBean = beans.find(b => b.id === formData.beanId);

  if (isLoading) {
    return (
      <Box display="flex" justifyContent="center" alignItems="center" minHeight={200}>
        <CircularProgress />
      </Box>
    );
  }

  return (
    <Box>
      <Grid2 container spacing={3}>
        {/* Coffee Bean Selection */}
        <BeanSelectColumn
          beans={beans}
          beanId={formData.beanId}
          selectedBean={selectedBean}
          onChange={handleBeanChange}
        />

        {/* Grinder Selection */}
        {selectedBean?.preGround ? (
          <Grid2 size={{ xs: 12, md: 4 }}>
            <Typography color="text.secondary">Pre-ground coffee, so no grinder is needed.</Typography>
          </Grid2>
        ) : (
          <GrinderSelectColumn
            grinders={grinders}
            grinderId={formData.grinderId}
            onChange={handleGrinderChange}
          />
        )}

        {/* Brewing Method Selection */}
        <MethodSelectColumn
          brewingMethod={formData.brewingMethod}
          onChange={handleMethodChange}
        />
      </Grid2>
    </Box>
  );
}
