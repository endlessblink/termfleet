export type PictureDraft = { name: string; data: string; type: string };
export type Draft = { text: string; pictures: PictureDraft[]; pending?: string };
export const emptyDraft = (): Draft => ({ text: '', pictures: [] });
function database(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('termcontrol-chat-drafts', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}
export async function loadDraft(conversation: string): Promise<Draft> {
  const db = await database();
  try {
    return await new Promise((resolve, reject) => {
      const request = db.transaction('drafts').objectStore('drafts').get(conversation);
      request.onsuccess = () => resolve(request.result ?? emptyDraft());
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}
export async function saveDraft(conversation: string, draft: Draft): Promise<void> {
  const db = await database();
  try {
    await new Promise<void>((resolve, reject) => {
      const transaction = db.transaction('drafts', 'readwrite');
      transaction.objectStore('drafts').put(draft, conversation);
      transaction.oncomplete = () => resolve();
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  } finally { db.close(); }
}
