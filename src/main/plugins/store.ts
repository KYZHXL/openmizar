// 共享产物存储（插件间内部工具，非插件类别）
const store = new Map<string, { content: string; ts: number }>();

export function putArtifact(path: string, content: string) {
  store.set(path, { content, ts: Date.now() });
  return { path, bytes: content.length, ts: Date.now() };
}
export function getArtifact(path: string) {
  return store.get(path);
}
export function listArtifacts() {
  return [...store.keys()];
}
