import { useStoredPreference } from './usePreference';

export const streakOptions = [
  { value: '2', label: '2 ngày' },
  { value: '3', label: '3 ngày' },
  { value: '5', label: '5 ngày' },
] as const;

type StreakPreference = { enabled: boolean; days: number };
const defaultPreference: StreakPreference = { enabled: false, days: 3 };
const allowedDays: readonly number[] = streakOptions.map(option => Number(option.value));

function parseStreak(stored: string | null): StreakPreference {
  if (stored === null) return defaultPreference;
  const disabled = stored.startsWith('off:');
  const days = Number(disabled ? stored.slice(4) : stored);
  return allowedDays.includes(days) ? { enabled: !disabled, days } : defaultPreference;
}

const serializeStreak = ({ enabled, days }: StreakPreference) => enabled ? String(days) : `off:${days}`;

// Personal preference: warn at login after this many consecutive working days without a check-in.
export function useAttendanceStreakSettings(email: string) {
  const { value, ready, save } = useStoredPreference(
    `marchix:attendance-streak:${email}`, defaultPreference, parseStreak, serializeStreak);
  return {
    ...value,
    ready,
    threshold: ready && value.enabled ? value.days : null,
    setEnabled: (enabled: boolean) => save({ ...value, enabled }),
    setDays: (days: number) => save({ ...value, days }),
  };
}
