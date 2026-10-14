import NetInfo from "@react-native-community/netinfo";
import { onlineManager } from "@tanstack/react-query";
import { useSyncExternalStore } from "react";

/**
 * Connection state from the phone, wired into TanStack Query: while offline, queries pause
 * instead of failing over and over, and refetch when the connection is back. There is no offline
 * mode: nothing is queued or saved on the device.
 */
export function startNetworkWatch(): () => void {
  return NetInfo.addEventListener((state) => {
    // `isInternetReachable` is null while unknown; only a definite "no" counts as offline.
    onlineManager.setOnline(state.isConnected !== false && state.isInternetReachable !== false);
  });
}

export function useIsOnline(): boolean {
  return useSyncExternalStore(
    (callback) => onlineManager.subscribe(callback),
    () => onlineManager.isOnline(),
    () => true,
  );
}
