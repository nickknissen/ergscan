import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HISTORY_KEY, type HistoryEntry } from '../core/history';
import { emptyRow } from '../core/workout';
import { emptySnapshot, merge, parseSnapshot } from './merge';
import { historyStore, workouts, type Device, type HistoryState, type HistoryStore } from './store';

beforeEach(() => {
  vi.stubGlobal('indexedDB', new IDBFactory());
  vi.stubGlobal('BroadcastChannel', undefined);
});
afterEach(() => vi.unstubAllGlobals());

function workout(id: string): HistoryEntry {
  return {
    id, extraColumn: null,
    workout: {
      startTime: new Date('2026-11-18T10:00:00Z'), splitDistance: 500, rows: [],
      summary: { ...emptyRow(), distanceM: 2000, durationDs: 4500 },
      dragFactor: null, name: null, notes: null, feeling: null, heartRates: null,
    },
  };
}

function legacyStorage(entries: readonly HistoryEntry[]): Storage {
  const data = new Map([[HISTORY_KEY, JSON.stringify(entries)]]);
  return {
    get length() { return data.size; },
    getItem: (key) => data.get(key) ?? null,
    setItem: (key, value) => { data.set(key, value); },
    removeItem: (key) => { data.delete(key); },
    clear: () => data.clear(),
    key: (index) => [...data.keys()][index] ?? null,
  };
}

it('migrates history once, preserves every record, and imports saves from an older open tab', async () => {
  const legacy = Array.from({ length: 100 }, (_, i) => workout('legacy-' + i));
  const storage = legacyStorage(legacy);
  const firstTab = historyStore(storage);
  await firstTab.initialize();
  expect(storage.getItem(HISTORY_KEY)).toBeNull();
  expect(workouts(await firstTab.read()).map((entry) => entry.id)).toEqual(legacy.map((entry) => entry.id));
  await firstTab.save(workout('new'), null);

  storage.setItem(HISTORY_KEY, JSON.stringify([workout('from-old-tab')]));
  const reloaded = historyStore(storage);
  await reloaded.initialize();
  await reloaded.initialize();
  const restored = workouts(await reloaded.read());
  expect(restored).toHaveLength(102);
  expect(restored.map((entry) => entry.id)).toContain('legacy-0');
  expect(restored.map((entry) => entry.id)).toContain('from-old-tab');
  expect(restored[0]?.workout.startTime).toBeInstanceOf(Date);
});

it('persists changes across reload and preserves changes made during an upload', async () => {
  const firstTab = historyStore(null);
  await firstTab.initialize();
  const device: Device = { id: 'phone', vault: 'example', token: 'token', key: 'key' };
  await firstTab.attach(device);
  const saved = await firstTab.save(workout('offline'), null);
  const reloaded = historyStore(null);
  await reloaded.initialize();
  const { pending } = await reloaded.read();
  expect(pending.map((change) => change.id)).toEqual(['offline']);
  await firstTab.save(workout('during-upload'), null);
  const remote = merge(emptySnapshot(), device.id, pending);
  await reloaded.accept(device, null, remote, '"1"');
  expect((await reloaded.read()).pending.map((change) => change.id)).toEqual(['during-upload']);

  await firstTab.remove(['offline']);
  const stale = await reloaded.save(workout('offline'), saved!.revision);
  expect(stale).toBeNull();
  expect(workouts(await reloaded.read()).map((entry) => entry.id)).toEqual(['during-upload']);
});

it('restores missing workouts once, keeps current versions and leaves deleted workouts deleted', async () => {
  const store = historyStore(null);
  await store.initialize();
  const edited = { ...workout('kept'), workout: { ...workout('kept').workout, name: 'Edited here' } };
  await store.save(edited, null);
  await store.save(workout('deleted'), null);
  await store.remove(['deleted']);

  const added = await store.restore([workout('kept'), workout('deleted'), workout('new'), workout('new')]);
  expect(added).toBe(1);
  const restored = workouts(await store.read());
  expect(restored.map((entry) => entry.id).sort()).toEqual(['kept', 'new']);
  expect(restored.find((entry) => entry.id === 'kept')?.workout.name).toBe('Edited here');
  expect(await store.restore([workout('new')])).toBe(0);
});

/** A history built by the store, in a fresh browser that has nothing stored yet. */
async function builtState(build: (store: HistoryStore) => Promise<void>): Promise<HistoryState> {
  const store = historyStore(null);
  await store.initialize();
  await build(store);
  const state = await store.read();
  vi.stubGlobal('indexedDB', new IDBFactory());
  return state;
}

/** Saves `state` the way builds under the app's old name, ErgScan, did. */
function saveInOldDatabase(state: HistoryState): Promise<void> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('ergscan', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('history');
    request.onsuccess = () => {
      const database = request.result;
      const transaction = database.transaction('history', 'readwrite');
      transaction.objectStore('history').put(state, 'state');
      transaction.oncomplete = () => {
        database.close();
        resolve();
      };
      transaction.onabort = () => reject(transaction.error);
    };
    request.onerror = () => reject(request.error);
  });
}

async function databaseNames() {
  return (await indexedDB.databases()).map((database) => database.name);
}

it('moves the history from the old database, unlinked from sync with unsent edits kept', async () => {
  const device: Device = { id: 'phone', vault: 'example', token: 'token', key: 'key' };
  await saveInOldDatabase(await builtState(async (store) => {
    await store.save(workout('synced'), null);
    await store.attach(device);
    await store.accept(device, null, merge(emptySnapshot(), device.id, (await store.read()).pending), '"1"');
    await store.save(workout('unsent'), null);
  }));

  const store = historyStore(null);
  await store.initialize();
  const state = await store.read();
  expect(state.device).toBeNull();
  expect(state.pending).toEqual([]);
  expect(workouts(state).map((entry) => entry.id).sort()).toEqual(['synced', 'unsent']);
  expect(workouts(state)[0]?.workout.startTime).toBeInstanceOf(Date);
  expect(await databaseNames()).toEqual(['n-ergsnap']);

  await store.save(workout('after'), null);
  const reloaded = historyStore(null);
  expect(workouts(await reloaded.read()).map((entry) => entry.id).sort()).toEqual(['after', 'synced', 'unsent']);
});

it('keeps a history the new database already has, as after a move cut short', async () => {
  const old = await builtState((store) => store.save(workout('old'), null).then(() => {}));
  const store = historyStore(null);
  await store.initialize();
  await store.save(workout('moved'), null);
  await saveInOldDatabase(old);

  const reloaded = historyStore(null);
  expect(workouts(await reloaded.read()).map((entry) => entry.id)).toEqual(['moved']);
  expect(await databaseNames()).toEqual(['n-ergsnap']);
});

it('never creates the old database', async () => {
  await historyStore(null).initialize();
  expect(await databaseNames()).toEqual(['n-ergsnap']);
});

it('queues restored workouts for upload on a linked device', async () => {
  const store = historyStore(null);
  await store.initialize();
  await store.attach({ id: 'phone', vault: 'example', token: 'token', key: 'key' });
  expect(await store.restore([workout('a'), workout('b')])).toBe(2);
  const { snapshot, pending } = await store.read();
  expect(pending.map((change) => change.id)).toEqual(['a', 'b']);
  // What other devices download must pass their validation.
  const uploaded = JSON.parse(JSON.stringify(merge(snapshot, 'phone', pending)));
  expect(parseSnapshot(uploaded).records.map((record) => record.id)).toEqual(['a', 'b']);
});
