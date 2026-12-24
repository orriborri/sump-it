import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { BarcodeScanner } from './BarcodeScanner';

const BARCODE = '8000070020580';
const track = { stop: vi.fn() };
const getUserMedia = vi.fn();
const detect = vi.fn();
const onScan = vi.fn();
const onClose = vi.fn();

const settle = (ms = 0) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  getUserMedia.mockResolvedValue({ getTracks: () => [track] });
  detect.mockResolvedValue([]);
  vi.stubGlobal(
    'BarcodeDetector',
    class {
      detect = detect;
    }
  );
  Object.defineProperty(navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  Reflect.deleteProperty(navigator, 'mediaDevices');
  Reflect.deleteProperty(navigator, 'vibrate');
});

describe('scanning with the camera', () => {
  it('reports the first valid barcode once and turns the camera off', async () => {
    const vibrate = vi.fn();
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    detect
      .mockRejectedValueOnce(new Error('frame not ready'))
      .mockResolvedValueOnce([{ rawValue: '8000070020581' }])
      .mockResolvedValue([{ rawValue: BARCODE }]);
    render(<BarcodeScanner onClose={onClose} onScan={onScan} />);
    await settle(500);
    expect(onScan).not.toHaveBeenCalled();
    await settle(1000);
    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan).toHaveBeenCalledWith(BARCODE);
    expect(track.stop).toHaveBeenCalled();
    expect(vibrate).toHaveBeenCalled();
  });

  it('works on a device that cannot vibrate', async () => {
    detect.mockResolvedValue([{ rawValue: BARCODE }]);
    render(<BarcodeScanner onClose={onClose} onScan={onScan} />);
    await settle(300);
    expect(onScan).toHaveBeenCalledWith(BARCODE);
  });

  it('turns the camera off when closed, even while it is starting', async () => {
    const { unmount } = render(<BarcodeScanner onClose={onClose} onScan={onScan} />);
    await settle();
    unmount();
    expect(track.stop).toHaveBeenCalledTimes(1);

    const early = render(<BarcodeScanner onClose={onClose} onScan={onScan} />);
    early.unmount();
    await settle();
    expect(track.stop).toHaveBeenCalledTimes(2);
  });

  it('ignores a refusal that arrives after closing', async () => {
    getUserMedia.mockRejectedValue(new Error('denied'));
    const { unmount } = render(<BarcodeScanner onClose={onClose} onScan={onScan} />);
    unmount();
    await settle();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });
});

describe('without a usable camera', () => {
  it('explains a refused camera', async () => {
    getUserMedia.mockRejectedValue(new Error('denied'));
    render(<BarcodeScanner onClose={onClose} onScan={onScan} />);
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent('The camera isn’t available');
  });

  it('explains a browser that cannot scan', async () => {
    vi.stubGlobal('BarcodeDetector', undefined);
    render(<BarcodeScanner onClose={onClose} onScan={onScan} />);
    await settle();
    expect(screen.getByRole('alert')).toHaveTextContent('Type the number instead');
    expect(getUserMedia).not.toHaveBeenCalled();
  });

  it('takes a typed number, checking it first', async () => {
    render(<BarcodeScanner onClose={onClose} onScan={onScan} />);
    await settle();
    const field = screen.getByLabelText('Or type the number');
    expect(screen.getByRole('button', { name: 'Use number' })).toBeDisabled();
    fireEvent.change(field, { target: { value: '8000070020581' } });
    fireEvent.click(screen.getByRole('button', { name: 'Use number' }));
    expect(screen.getByText(/isn’t a complete barcode/)).toBeInTheDocument();
    fireEvent.change(field, { target: { value: BARCODE } });
    expect(screen.queryByText(/isn’t a complete barcode/)).not.toBeInTheDocument();
    fireEvent.keyDown(field, { key: 'a' });
    expect(onScan).not.toHaveBeenCalled();
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(onScan).toHaveBeenCalledWith(BARCODE);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });
});
