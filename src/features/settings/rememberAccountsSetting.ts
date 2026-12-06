import { clearRecentAccounts, rememberAccountsKey } from '../auth/recentAccounts';
import { useStoredPreference } from './usePreference';

const parse = (stored: string | null) => stored !== 'off';
const serialize = (enabled: boolean) => enabled ? 'on' : 'off';

export function useRememberAccounts() {
  const { value, ready, save } = useStoredPreference(rememberAccountsKey, true, parse, serialize);
  return {
    enabled: value,
    ready,
    // Turning the option off also forgets the accounts already stored on this device.
    async setEnabled(enabled: boolean) {
      await save(enabled);
      if (!enabled) await clearRecentAccounts();
    },
  };
}
