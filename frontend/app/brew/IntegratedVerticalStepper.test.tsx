import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';

import { IntegratedVerticalStepper } from './IntegratedVerticalStepper';

const steps = ['Equipment', 'Parameters', 'Brew'];

function stepper(activeStep: number) {
  return (
    <IntegratedVerticalStepper
      steps={steps}
      activeStep={activeStep}
      getStepInstructions={(index) => `Do ${index}`}
      getStepContent={(index) => <div>Content {index}</div>}
      getStepSummary={(index) => `Chose ${index}`}
    />
  );
}

describe('IntegratedVerticalStepper', () => {
  it('shows every label but only the active step’s form', () => {
    render(stepper(1));
    for (const label of steps) {
      expect(screen.getByRole('heading', { name: label })).toBeInTheDocument();
    }
    expect(screen.getByText('Do 1')).toBeInTheDocument();
    expect(screen.getByText('Content 1')).toBeInTheDocument();
    expect(screen.queryByText('Content 0')).not.toBeInTheDocument();
    expect(screen.getByText('Current Step')).toBeInTheDocument();
  });

  it('shows what was chosen in completed steps', () => {
    render(stepper(2));
    expect(screen.getAllByText('Completed')).toHaveLength(2);
    expect(screen.getByText('✓ Chose 0')).toBeInTheDocument();
    expect(screen.getByText('✓ Chose 1')).toBeInTheDocument();
  });

  it('moves focus to the new step, but not on first render', () => {
    const { rerender } = render(stepper(0));
    expect(document.body).toHaveFocus();
    rerender(stepper(1));
    expect(screen.getByRole('heading', { name: 'Parameters' })).toHaveFocus();
  });
});
