// Route entry for `/board`, the kitchen wall display.
'use client';

import { KitchenBoard } from './KitchenBoard';

/** Mounts {@link KitchenBoard} with the real typed client. */
export default function BoardPage() {
  return <KitchenBoard />;
}
