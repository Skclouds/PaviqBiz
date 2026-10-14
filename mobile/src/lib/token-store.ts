import * as SecureStore from "expo-secure-store";

/**
 * Credentials on the device.
 *
 * - The refresh token (long-lived) is kept in SecureStore: Android Keystore-backed encryption,
 *   excluded from Android Auto Backup by the expo-secure-store plugin.
 * - The access token (short-lived) is kept in memory only and is re-obtained on app start.
 *
 * Never AsyncStorage, never logs.
 */
const REFRESH_KEY = "pb.refresh";

let accessToken: string | null = null;

export const tokenStore = {
  getAccess: (): string | null => accessToken,
  setAccess: (token: string | null): void => {
    accessToken = token;
  },
  getRefresh: (): Promise<string | null> => SecureStore.getItemAsync(REFRESH_KEY),
  setRefresh: (token: string): Promise<void> => SecureStore.setItemAsync(REFRESH_KEY, token),
  async clear(): Promise<void> {
    accessToken = null;
    await SecureStore.deleteItemAsync(REFRESH_KEY);
  },
};
