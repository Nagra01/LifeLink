const engine = new Worker(new URL('./runtime.js', import.meta.url), { type: 'module' });
let sequence = 0;
let failed = false;
const pending = new Map<number, { resolve: (result: any) => void; reject: (e: Error) => void }>();
engine.onmessage = ({ data }) => {
  const item = pending.get(data.id);
  if (!item) return;
  pending.delete(data.id);
  if (data.error) item.reject(new Error(data.error));
  else item.resolve(data.value);
};
engine.onerror = () => {
  failed = true;
  for (const item of pending.values())
    item.reject(new Error('Reload the page to restart the route engine.'));
  pending.clear();
};
export async function pagesRequest<T>(path: string, init?: RequestInit): Promise<T> {
  if (failed) throw new Error('Reload the page to restart the route engine.');
  const body = init?.body ? JSON.parse(init.body as string) : {};
  const id = ++sequence;
  const signal = init?.signal;
  const cancel = () => {
    pending.get(id)?.reject(new DOMException('Request cancelled', 'AbortError'));
    pending.delete(id);
  };
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve, reject });
    if (signal?.aborted) return cancel();
    signal?.addEventListener('abort', cancel, { once: true });
    engine.postMessage({ id, path, body, method: init?.method || 'GET' });
  }).finally(() => signal?.removeEventListener('abort', cancel));
}
