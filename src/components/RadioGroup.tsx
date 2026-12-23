import { useRef, type KeyboardEvent } from 'react';

const STEP: Record<string, number> = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };

/**
 * A row of buttons where one is chosen. It works like a set of radio buttons: Tab stops once, on the
 * chosen one, and the arrow keys (or Home and End) move the choice.
 */
export function RadioGroup<T extends string>({
  label,
  options,
  value,
  onChange,
  disabled = false,
  buttonClassName = '',
}: {
  label: string;
  options: readonly { value: T; label: string; hint?: string }[];
  value: T;
  onChange(value: NoInfer<T>): void;
  disabled?: boolean;
  buttonClassName?: string;
}) {
  const groupRef = useRef<HTMLDivElement>(null);

  const onKeyDown = (event: KeyboardEvent) => {
    const last = options.length - 1;
    const current = options.findIndex((o) => o.value === value);
    const step = STEP[event.key];
    const next =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? last
          : step && (current + step + options.length) % options.length;
    if (next === undefined) return;
    event.preventDefault();
    onChange(options[next]!.value);
    groupRef.current?.querySelectorAll('button')[next]?.focus();
  };

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label={label}
      onKeyDown={onKeyDown}
      className="inline-flex w-fit gap-1 rounded-xl border-2 border-ink bg-panel p-1"
    >
      {options.map((option) => {
        const selected = option.value === value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            title={option.hint}
            disabled={disabled}
            onClick={() => onChange(option.value)}
            className={`min-h-9 rounded-lg font-display text-sm transition disabled:cursor-not-allowed ${buttonClassName} ${selected ? 'bg-dex text-white' : 'text-ink-soft enabled:hover:bg-paper'} ${disabled && !selected ? 'opacity-40' : ''}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
