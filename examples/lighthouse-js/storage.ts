import type { SaveData, SaveSlotInfo, SaveStore } from '@crumb/core';

const STORAGE_KEY = 'crumb.example.lighthouse.saves.v1';

type SaveMap = Record<string, SaveData>;

function isSaveData(value: unknown): value is SaveData {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    (value as { formatVersion?: unknown }).formatVersion === 1 &&
    typeof (value as { storyId?: unknown }).storyId === 'string'
  );
}

/**
 * Tiny localStorage save store for the web example. The production platform
 * store (IndexedDB/Tauri) arrives with task 5.4, but the SaveStore contract is
 * already the one the player uses.
 */
export function createLocalStorageSaveStore(storage: Storage, key = STORAGE_KEY): SaveStore {
  function readMap(): SaveMap {
    try {
      const raw = storage.getItem(key);
      if (raw === null) {
        return {};
      }
      const parsed: unknown = JSON.parse(raw);
      if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
        return {};
      }
      return Object.fromEntries(
        Object.entries(parsed).filter(([, value]) => isSaveData(value)),
      ) as SaveMap;
    } catch {
      return {};
    }
  }

  function writeMap(map: SaveMap): void {
    try {
      storage.setItem(key, JSON.stringify(map));
    } catch {
      // A full or disabled storage should not stop the story.
    }
  }

  return {
    async list(): Promise<SaveSlotInfo[]> {
      return Object.entries(readMap()).map(([id, data]) => ({
        id,
        storyId: data.storyId,
        storyVersion: data.storyVersion,
        savedAt: data.savedAt,
        scene: data.state.scene,
      }));
    },
    async read(id: string): Promise<SaveData | null> {
      return readMap()[id] ?? null;
    },
    async write(id: string, data: SaveData): Promise<void> {
      const map = readMap();
      map[id] = data;
      writeMap(map);
    },
    async delete(id: string): Promise<void> {
      const map = readMap();
      delete map[id];
      writeMap(map);
    },
  };
}
