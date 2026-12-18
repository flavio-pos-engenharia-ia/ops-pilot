import {
  DEFAULT_API_BASE_URL,
  normalizeApiBaseUrl,
  themeModeSchema,
  type ThemeMode,
} from "../schemas/api.ts";

export const API_BASE_URL_STORAGE_KEY = "opspilot.warRoom.apiBaseUrl";
export const THEME_STORAGE_KEY = "opspilot.warRoom.theme";
export const USER_ID_STORAGE_KEY = "opspilot.warRoom.userId";
export const DEFAULT_WAR_ROOM_USER_ID = "operator-war-room";

export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

function browserStorage(): KeyValueStorage | null {
  try {
    if (typeof globalThis !== "undefined" && "localStorage" in globalThis && globalThis.localStorage) {
      return globalThis.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

export function resolveDefaultApiBaseUrl(envUrl?: string): string {
  if (envUrl && envUrl.trim().length > 0) {
    try {
      return normalizeApiBaseUrl(envUrl);
    } catch {
      return DEFAULT_API_BASE_URL;
    }
  }
  return DEFAULT_API_BASE_URL;
}

export function loadApiBaseUrl(
  storage: KeyValueStorage | null = browserStorage(),
  fallbackUrl: string = DEFAULT_API_BASE_URL,
): string {
  const safeFallback = resolveDefaultApiBaseUrl(fallbackUrl);
  const stored = storage?.getItem(API_BASE_URL_STORAGE_KEY);
  if (!stored) {
    return safeFallback;
  }
  try {
    return normalizeApiBaseUrl(stored);
  } catch {
    return safeFallback;
  }
}

export function saveApiBaseUrl(
  rawUrl: string,
  storage: KeyValueStorage | null = browserStorage(),
): string {
  const normalized = normalizeApiBaseUrl(rawUrl);
  storage?.setItem(API_BASE_URL_STORAGE_KEY, normalized);
  return normalized;
}

export function resetApiBaseUrl(
  storage: KeyValueStorage | null = browserStorage(),
  fallbackUrl: string = DEFAULT_API_BASE_URL,
): string {
  storage?.removeItem(API_BASE_URL_STORAGE_KEY);
  return resolveDefaultApiBaseUrl(fallbackUrl);
}

export function loadThemeMode(
  storage: KeyValueStorage | null = browserStorage(),
): ThemeMode {
  const raw = storage?.getItem(THEME_STORAGE_KEY);
  const parsed = themeModeSchema.safeParse(raw);
  return parsed.success ? parsed.data : "system";
}

export function saveThemeMode(
  mode: ThemeMode,
  storage: KeyValueStorage | null = browserStorage(),
): ThemeMode {
  const validated = themeModeSchema.parse(mode);
  storage?.setItem(THEME_STORAGE_KEY, validated);
  return validated;
}

export function resolveEffectiveTheme(
  mode: ThemeMode,
  systemPrefersDark: boolean,
): "light" | "dark" {
  if (mode === "system") {
    return systemPrefersDark ? "dark" : "light";
  }
  return mode;
}

export function loadOrCreateUserId(
  storage: KeyValueStorage | null = browserStorage(),
): string {
  const existing = storage?.getItem(USER_ID_STORAGE_KEY)?.trim();
  if (existing) {
    return existing;
  }
  storage?.setItem(USER_ID_STORAGE_KEY, DEFAULT_WAR_ROOM_USER_ID);
  return DEFAULT_WAR_ROOM_USER_ID;
}
