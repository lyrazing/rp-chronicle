import { DEFAULT_CORE_SYSTEM_PROMPT, DEFAULT_V3_RESOURCES, createDemoStoryBundle } from './v3_defaults.js';

const DB_NAME = 'rp_chronicle_db_v1';
const DB_VERSION = 1;

const STORES = [
  'stories',
  'states',
  'chapters',
  'documents',
  'doc_history',
  'worldbooks',
  'firewall',
  'micro_objects',
  'foreshadowings',
  'messages',
  'settings'
];

let dbPromise = null;

export function openDB() {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      for (const name of STORES) {
        if (!db.objectStoreNames.contains(name)) {
          const keyPath = name === 'states' ? 'storyId' : name === 'settings' ? 'key' : 'id';
          const store = db.createObjectStore(name, { keyPath });
          if (['chapters', 'documents', 'worldbooks', 'firewall', 'micro_objects', 'foreshadowings', 'messages'].includes(name)) {
            store.createIndex('by_story', 'storyId', { unique: false });
          }
          if (name === 'doc_history') {
            store.createIndex('by_doc', 'docId', { unique: false });
          }
        }
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

async function tx(storeName, mode, fn) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(storeName, mode);
    const store = transaction.objectStore(storeName);
    const res = fn(store);
    transaction.oncomplete = () => resolve(res?.result ?? res);
    transaction.onerror = () => reject(transaction.error);
  });
}

export const dbAPI = {
  async getAll(storeName) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const req = db.transaction(storeName, 'readonly').objectStore(storeName).getAll();
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  },

  async getById(storeName, key) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const req = db.transaction(storeName, 'readonly').objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  },

  async getByStory(storeName, storyId) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const store = db.transaction(storeName, 'readonly').objectStore(storeName);
      const req = store.index('by_story').getAll(storyId);
      req.onsuccess = () => resolve(req.result || []);
      req.onerror = () => reject(req.error);
    });
  },

  async getGlobalAndStory(storeName, storyId) {
    const [own, shared] = await Promise.all([
      this.getByStory(storeName, storyId),
      this.getByStory(storeName, '__global__')
    ]);
    return [...shared, ...own];
  },

  async getDocHistory(docId) {
    const db = await openDB();
    return new Promise((resolve, reject) => {
      const store = db.transaction('doc_history', 'readonly').objectStore('doc_history');
      const req = store.index('by_doc').getAll(docId);
      req.onsuccess = () => {
        const items = req.result || [];
        items.sort((a, b) => (b.version || 0) - (a.version || 0));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  },

  async put(storeName, item) {
    return tx(storeName, 'readwrite', (store) => store.put(item));
  },

  async remove(storeName, key) {
    return tx(storeName, 'readwrite', (store) => store.delete(key));
  },

  async saveDocumentWithHistory(doc, reason = '手动编辑') {
    const existing = await this.getById('documents', doc.id);
    if (existing && existing.content !== doc.content) {
      await this.put('doc_history', {
        id: `hist-${doc.id}-${Date.now()}`,
        docId: doc.id,
        storyId: doc.storyId,
        version: existing.version || 1,
        content: existing.content,
        summary: existing.summary || '',
        reason,
        savedAt: new Date().toISOString()
      });
      doc.version = (existing.version || 1) + 1;
    } else if (!doc.version) {
      doc.version = 1;
    }
    doc.updatedAt = new Date().toISOString();
    await this.put('documents', doc);
    return doc;
  },

  async getSettings() {
    const raw = await this.getById('settings', 'global');
    if (raw) return raw.value;
    const defaults = {
      provider: 'mock',
      geminiApiKey: '',
      geminiModel: 'gemini-2.5-flash',
      openaiBaseUrl: 'https://api.openai.com/v1',
      openaiApiKey: '',
      openaiModel: 'gpt-4o-mini',
      temperature: 0.85,
      maxTokens: 4096,
      lengthStyle: 'standard',
      syncToken: '',
      syncGistId: '',
      syncAuto: false,
      lastSyncedAt: '',
      coreSystemPrompt: DEFAULT_CORE_SYSTEM_PROMPT,
      resources: DEFAULT_V3_RESOURCES,
      theme: 'mist'
    };
    await this.put('settings', { key: 'global', value: defaults });
    return defaults;
  },

  async saveSettings(value) {
    await this.put('settings', { key: 'global', value });
    return value;
  },

  async ensureSeeded() {
    await this.getSettings();
    const stories = await this.getAll('stories');
    if (stories.length > 0) return stories;

    const demo = createDemoStoryBundle();
    await this.put('stories', demo.story);
    await this.put('states', demo.state);
    for (const c of demo.chapters) await this.put('chapters', c);
    for (const d of demo.documents) await this.put('documents', d);
    for (const w of demo.worldbooks) await this.put('worldbooks', w);
    for (const f of demo.firewallItems) await this.put('firewall', f);
    for (const m of demo.microObjects) await this.put('micro_objects', m);
    for (const fs of demo.foreshadowings) await this.put('foreshadowings', fs);
    for (const msg of demo.messages) await this.put('messages', msg);
    return [demo.story];
  },

  async exportFullBackup() {
    const dump = { exportedAt: new Date().toISOString(), app: 'rp-chronicle-v3', stores: {} };
    for (const name of STORES) {
      dump.stores[name] = await this.getAll(name);
    }
    return dump;
  },

  async importFullBackup(dump) {
    if (!dump?.stores) throw new Error('无效的备份文件格式');
    for (const name of STORES) {
      const items = dump.stores[name] || [];
      for (const item of items) {
        await this.put(name, item);
      }
    }
  }
};
