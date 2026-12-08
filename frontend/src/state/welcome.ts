import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export const WELCOME_KEY = 'medifind.welcome.seen.v1';

let memorySeen = false;

export async function hasSeenWelcome(): Promise<boolean> {
  if (memorySeen) return true;
  try {
    if (Platform.OS === 'web') {
      const seen = typeof window !== 'undefined' && window.localStorage.getItem(WELCOME_KEY) === 'yes';
      if (seen) memorySeen = true;
      return seen;
    }
    const value = await SecureStore.getItemAsync(WELCOME_KEY);
    const seen = value === 'yes';
    if (seen) memorySeen = true;
    return seen;
  } catch {
    return memorySeen;
  }
}

export async function markWelcomeSeen(): Promise<void> {
  memorySeen = true;
  try {
    if (Platform.OS === 'web') {
      if (typeof window !== 'undefined') window.localStorage.setItem(WELCOME_KEY, 'yes');
      return;
    }
    await SecureStore.setItemAsync(WELCOME_KEY, 'yes');
  } catch {
    // In-memory fallback keeps navigation unblocked if device storage is unavailable.
  }
}
