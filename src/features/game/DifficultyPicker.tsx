import { RadioGroup } from '../../components/RadioGroup.tsx';
import { DIFFICULTY_PROFILES, type DifficultyLevel } from '../../domain/clues/difficulty.ts';

const OPTIONS: { value: DifficultyLevel; label: string; hint: string }[] = [
  { value: 'easy', label: 'Easy', hint: 'Stronger clues' },
  { value: 'normal', label: 'Normal', hint: 'Balanced clues' },
  { value: 'hard', label: 'Hard', hint: 'Vaguer clues' },
];

// Guards against the list drifting from the real profiles.
for (const { value: level } of OPTIONS)
  if (!(level in DIFFICULTY_PROFILES)) throw new Error(`Unknown level ${level}`);

/** Picks how strong the clues are. Locked once a game has started, so clues never change mid-game. */
export function DifficultyPicker({
  value,
  onChange,
  disabled = false,
}: {
  value: DifficultyLevel;
  onChange(level: DifficultyLevel): void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <RadioGroup
        label="Clue difficulty"
        options={OPTIONS}
        value={value}
        onChange={onChange}
        disabled={disabled}
        buttonClassName="px-4"
      />
      <p className="text-xs text-ink-soft">
        {disabled
          ? 'Difficulty can be changed between games.'
          : OPTIONS.find((o) => o.value === value)?.hint}
      </p>
    </div>
  );
}
