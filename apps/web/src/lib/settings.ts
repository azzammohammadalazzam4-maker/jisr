import { useCallback, useEffect, useState } from "react";

export type Settings = {
  maxDistance: number;
  energy: number;
  tts: boolean;
  speechLang: string;
  signerName: string;
};

// v2: the default acceptance threshold was raised for real camera movement.
const KEY = "jisr.settings.v2";

export const DEFAULT_SETTINGS: Settings = {
  maxDistance: 0.65,
  energy: 0.006,
  tts: true,
  speechLang: "ar-JO",
  signerName: "",
};

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULT_SETTINGS;
    return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<Settings>) };
  } catch {
    return DEFAULT_SETTINGS;
  }
}

export function saveSettings(settings: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* storage may be disabled; the app keeps working with in-memory state */
  }
}

export function useSettings(): [Settings, (patch: Partial<Settings>) => void] {
  const [settings, setSettings] = useState<Settings>(() => loadSettings());

  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  const update = useCallback((patch: Partial<Settings>) => {
    setSettings((current) => ({ ...current, ...patch }));
  }, []);

  return [settings, update];
}
