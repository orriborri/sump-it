// The brew as one sentence with blanks: an optional view of steps 1 and 2.
'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';

import type { ActiveBean, Grinder } from '@/lib/api/types';
import { parseBrewingMethod, parseNumber, type BrewFormData } from '@/lib/brew/recipe';
import { BREWING_METHODS } from '@/lib/brewing-methods';

/** Props for {@link BrewSentence}. */
interface BrewSentenceProps {
  formData: BrewFormData;
  updateFormData: (updates: Partial<BrewFormData>) => void;
  beans: ActiveBean[];
  grinders: Grinder[];
}

const blank = {
  font: 'inherit',
  fontWeight: 600,
  color: '#2C1810',
  background: '#FBF3EA',
  border: 0,
  borderBottom: '2px solid #8B4513',
  minHeight: 44,
  maxWidth: '100%',
} as const;

/** Native controls keep each blank inline and open the phone's own picker. */
export function BrewSentence({ formData, updateFormData, beans, grinders }: BrewSentenceProps) {
  /** A blank filled by choosing. */
  const choice = (id: string, label: string, value: string, onPick: (value: string) => void, options: ReactNode) => (
    <select id={id} aria-label={label} value={value} style={blank} onChange={(e) => onPick(e.target.value)}>
      <option value="" disabled>
        {label.toLowerCase()}
      </option>
      {options}
    </select>
  );
  /** A blank filled by typing a number. */
  const amount = (id: string, label: string, key: 'coffeeGrams' | 'waterGrams' | 'grindSetting') => (
    <input
      id={id}
      aria-label={label}
      type="number"
      value={formData[key] as number}
      style={{ ...blank, width: '4.5em' }}
      onChange={(e) => updateFormData({ [key]: parseNumber(e.target.value) })}
    />
  );

  return (
    <Box component="p" sx={{ fontSize: '1.25rem', lineHeight: 2.6 }}>
      Brewing{' '}
      {choice(
        'bean-select',
        'Coffee bean',
        formData.beanId,
        (beanId) => updateFormData({ beanId }),
        beans.map((bean) => (
          <option key={bean.id} value={bean.id}>
            {bean.name}
          </option>
        ))
      )}
      {formData.grindSetting === null ? (
        ', already ground, '
      ) : (
        <>
          {' '}
          ground on the{' '}
          {choice(
            'grinder-select',
            'Grinder',
            formData.grinderId,
            (grinderId) => updateFormData({ grinderId }),
            grinders.map((grinder) => (
              <option key={grinder.id} value={grinder.id}>
                {grinder.brand} {grinder.model}
              </option>
            ))
          )}{' '}
          at {amount('grind-input', 'Grind setting', 'grindSetting')}{' '}
        </>
      )}
      with{' '}
      {choice(
        'method-select',
        'Brewing method',
        formData.brewingMethod,
        (method) => updateFormData({ brewingMethod: parseBrewingMethod(method) }),
        BREWING_METHODS.map(({ value, label }) => (
          <option key={value} value={value}>
            {label}
          </option>
        ))
      )}
      : {amount('coffee-input', 'Coffee', 'coffeeGrams')} g coffee and {amount('water-input', 'Water', 'waterGrams')} g
      water.
    </Box>
  );
}
