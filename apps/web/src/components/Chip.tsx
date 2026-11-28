import type { ReactNode } from 'react';

interface ChipProps {
  selected: boolean;
  onClick: () => void;
  children: ReactNode;
}

/** A filter pill: a toggle button that reports its state with `aria-pressed`. */
export function Chip({ selected, onClick, children }: ChipProps) {
  return (
    <button type="button" className="ui-chip" aria-pressed={selected} onClick={onClick}>
      {children}
    </button>
  );
}
