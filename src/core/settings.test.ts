import { describe, expect, it } from 'vitest';
import {
  ACCENT_KEY,
  AGE_KEY,
  clearAppData,
  estimatedMaxHeartRate,
  HIDE_INTRO_KEY,
  LIST_PANE_KEY,
  LIST_WIDTH,
  loadAccent,
  loadListPane,
  saveListPane,
  loadHeartRate,
  loadIntroHidden,
  loadTheme,
  MAX_HR_KEY,
  maxHeartRate,
  moveOldKeys,
  parseWholeNumber,
  saveAccent,
  saveHeartRate,
  saveIntroHidden,
  saveTheme,
  THEME_KEY,
} from './settings';

function memoryStorage(entries: Record<string, string> = {}) {
  const data = new Map(Object.entries(entries));
  return {
    data,
    get length() {
      return data.size;
    },
    key: (i: number) => [...data.keys()][i] ?? null,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => void data.set(key, value),
    removeItem: (key: string) => void data.delete(key),
  };
}

describe('theme', () => {
  it('defaults to system when nothing or something unknown is stored', () => {
    expect(loadTheme(memoryStorage())).toBe('system');
    expect(loadTheme(memoryStorage({ [THEME_KEY]: 'sepia' }))).toBe('system');
    expect(loadTheme(null)).toBe('system');
  });

  it('round-trips light and dark', () => {
    const storage = memoryStorage();
    saveTheme(storage, 'dark');
    expect(loadTheme(storage)).toBe('dark');
    saveTheme(storage, 'light');
    expect(loadTheme(storage)).toBe('light');
  });

  it('removes the stored value when going back to system', () => {
    const storage = memoryStorage({ [THEME_KEY]: 'dark' });
    saveTheme(storage, 'system');
    expect(storage.data.has(THEME_KEY)).toBe(false);
  });
});

describe('accent', () => {
  it('defaults when nothing or something unknown is stored', () => {
    expect(loadAccent(memoryStorage())).toBe('default');
    expect(loadAccent(memoryStorage({ [ACCENT_KEY]: 'chartreuse' }))).toBe('default');
    expect(loadAccent(null)).toBe('default');
  });

  it('round-trips a color and clears the key for default', () => {
    const storage = memoryStorage();
    saveAccent(storage, 'teal');
    expect(loadAccent(storage)).toBe('teal');
    saveAccent(storage, 'default');
    expect(storage.data.has(ACCENT_KEY)).toBe(false);
  });
});

describe('intro visibility', () => {
  it('shows the intro unless it was hidden', () => {
    expect(loadIntroHidden(memoryStorage())).toBe(false);
    expect(loadIntroHidden(null)).toBe(false);
  });

  it('remembers hiding and clears the key when shown again', () => {
    const storage = memoryStorage();
    saveIntroHidden(storage, true);
    expect(loadIntroHidden(storage)).toBe(true);
    saveIntroHidden(storage, false);
    expect(storage.data.has(HIDE_INTRO_KEY)).toBe(false);
  });
});

describe('heart rate', () => {
  it('has neither max HR nor age by default or when stored values are not whole numbers', () => {
    expect(loadHeartRate(memoryStorage())).toEqual({ measuredMax: null, age: null });
    expect(loadHeartRate(memoryStorage({ [MAX_HR_KEY]: 'fast', [AGE_KEY]: '-3' }))).toEqual({ measuredMax: null, age: null });
    expect(loadHeartRate(null)).toEqual({ measuredMax: null, age: null });
  });

  it('round-trips both values and clears the keys when emptied', () => {
    const storage = memoryStorage();
    saveHeartRate(storage, { measuredMax: 192, age: 40 });
    expect(loadHeartRate(storage)).toEqual({ measuredMax: 192, age: 40 });
    saveHeartRate(storage, { measuredMax: null, age: null });
    expect(storage.data.size).toBe(0);
  });

  it('estimates max HR as 220 minus age', () => {
    expect(maxHeartRate({ measuredMax: null, age: 40 })).toBe(180);
    expect(estimatedMaxHeartRate(40)).toBe(180);
  });

  it('accepts only positive whole numbers as input', () => {
    expect(parseWholeNumber(' 185 ')).toBe(185);
    expect(parseWholeNumber('0')).toBeNull();
    expect(parseWholeNumber('18.5')).toBeNull();
    expect(parseWholeNumber('')).toBeNull();
  });

  it('prefers a measured max HR over the age estimate', () => {
    expect(maxHeartRate({ measuredMax: 195, age: 40 })).toBe(195);
  });

  it('has no max HR when nothing is given', () => {
    expect(maxHeartRate({ measuredMax: null, age: null })).toBeNull();
    expect(maxHeartRate({ measuredMax: null, age: 220 })).toBeNull();
  });
});

describe('clearAppData', () => {
  it('removes every app key and leaves other keys alone', () => {
    const storage = memoryStorage({
      'n-ergsnap.history': '[]',
      'n-ergsnap.guideSeen': '1',
      [THEME_KEY]: 'dark',
      'other.app': 'keep',
    });
    clearAppData(storage);
    expect([...storage.data.keys()]).toEqual(['other.app']);
  });
});

describe('moveOldKeys', () => {
  it('moves the keys stored under the old name and leaves other keys alone', () => {
    const storage = memoryStorage({
      'ergscan.theme': 'dark',
      'ergscan.maxHr': '190',
      'ergscan.draft': '{"workout":1}',
      'other.app': 'keep',
    });
    moveOldKeys(storage);
    expect(Object.fromEntries(storage.data)).toEqual({
      [THEME_KEY]: 'dark',
      [MAX_HR_KEY]: '190',
      'n-ergsnap.draft': '{"workout":1}',
      'other.app': 'keep',
    });
  });

  it('keeps a value already stored under the new key', () => {
    const storage = memoryStorage({ 'ergscan.theme': 'dark', [THEME_KEY]: 'light' });
    moveOldKeys(storage);
    expect(Object.fromEntries(storage.data)).toEqual({ [THEME_KEY]: 'light' });
  });

  it('does nothing the second time', () => {
    const storage = memoryStorage({ [THEME_KEY]: 'dark' });
    moveOldKeys(storage);
    expect(Object.fromEntries(storage.data)).toEqual({ [THEME_KEY]: 'dark' });
  });
});

describe('list pane', () => {
  it('defaults to the initial width, expanded', () => {
    expect(loadListPane(memoryStorage())).toEqual({ width: LIST_WIDTH.initial, collapsed: false });
    expect(loadListPane(memoryStorage({ [LIST_PANE_KEY]: 'junk' }))).toEqual({ width: LIST_WIDTH.initial, collapsed: false });
    expect(loadListPane(null)).toEqual({ width: LIST_WIDTH.initial, collapsed: false });
  });

  it('round-trips width and collapse, clamping stored widths', () => {
    const storage = memoryStorage();
    saveListPane(storage, { width: 400, collapsed: true });
    expect(loadListPane(storage)).toEqual({ width: 400, collapsed: true });
    expect(loadListPane(memoryStorage({ [LIST_PANE_KEY]: '9999' })).width).toBe(LIST_WIDTH.max);
  });

  it('forgets the key when back to the default layout', () => {
    const storage = memoryStorage({ [LIST_PANE_KEY]: '400' });
    saveListPane(storage, { width: LIST_WIDTH.initial, collapsed: false });
    expect(storage.data.has(LIST_PANE_KEY)).toBe(false);
  });
});
