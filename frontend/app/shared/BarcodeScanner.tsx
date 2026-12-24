// Reads the barcode on a bag with the camera, or takes it typed.
'use client';

import { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Stack,
  TextField,
} from '@mui/material';

import { normalizeBarcode } from '@/lib/beans/barcode';

/** The part of the browser's Barcode Detection API used here; TypeScript has no types for it. */
interface Detector {
  detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options: { formats: string[] }) => Detector;
  }
}

/** Props for {@link BarcodeScanner}. */
interface BarcodeScannerProps {
  onClose: () => void;
  /** Receives one valid, normalised barcode. */
  onScan: (barcode: string) => void;
}

/** Mount to start scanning; unmounting turns the camera off. */
export function BarcodeScanner({ onClose, onScan }: BarcodeScannerProps) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [typed, setTyped] = useState('');
  const [invalid, setInvalid] = useState(false);
  const report = useRef(onScan);
  report.current = onScan;

  useEffect(() => {
    if (!video) {
      return undefined;
    }
    if (!window.BarcodeDetector || !navigator.mediaDevices) {
      setProblem('This browser can’t scan barcodes. Type the number instead, or use Chrome on Android.');
      return undefined;
    }
    const detector = new window.BarcodeDetector({ formats: ['ean_13', 'ean_8', 'upc_a'] });
    let stream: MediaStream | undefined;
    let timer: ReturnType<typeof setInterval> | undefined;
    let closed = false;

    /** Turn the camera off, whether or not it had started. */
    const stop = () => {
      closed = true;
      clearInterval(timer);
      stream?.getTracks().forEach((track) => track.stop());
    };

    /** Show the camera and look for a barcode a few times a second. */
    const start = async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment', width: { ideal: 1920 }, height: { ideal: 1080 } },
        });
        if (closed) {
          stop();
          return;
        }
        video.srcObject = stream;
        await video.play();
      } catch {
        if (!closed) {
          setProblem('The camera isn’t available. Allow it in the browser’s site settings, or type the number.');
        }
        return;
      }
      timer = setInterval(async () => {
        // A frame that is not ready yet is simply skipped.
        const found = await detector.detect(video).catch(() => []);
        const barcode = found.map(({ rawValue }) => normalizeBarcode(rawValue)).find(Boolean);
        if (barcode && !closed) {
          stop();
          navigator.vibrate?.(60);
          report.current(barcode);
        }
      }, 250);
    };
    void start();
    return stop;
  }, [video]);

  const submit = () => {
    const barcode = normalizeBarcode(typed);
    if (barcode) {
      onScan(barcode);
    } else {
      setInvalid(true);
    }
  };

  return (
    <Dialog open onClose={onClose} fullWidth maxWidth="xs">
      <DialogTitle>Scan the barcode on the bag</DialogTitle>
      <DialogContent>
        <Stack spacing={2}>
          <video
            ref={setVideo}
            muted
            playsInline
            hidden={problem !== null}
            aria-label="Camera view"
            style={{ width: '100%', aspectRatio: '4 / 3', objectFit: 'cover', background: '#2C1810', borderRadius: 8 }}
          />
          {problem && <Alert severity="info">{problem}</Alert>}
          <TextField
            label="Or type the number"
            value={typed}
            error={invalid}
            helperText={invalid ? 'That isn’t a complete barcode. Check the digits.' : ' '}
            inputProps={{ inputMode: 'numeric' }}
            onChange={(e) => {
              setTyped(e.target.value);
              setInvalid(false);
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                // Closing returns focus to the button that opened this, and the
                // same key press would then open it again.
                e.preventDefault();
                submit();
              }
            }}
          />
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose}>Close</Button>
        <Button variant="contained" onClick={submit} disabled={typed.trim() === ''}>
          Use number
        </Button>
      </DialogActions>
    </Dialog>
  );
}
