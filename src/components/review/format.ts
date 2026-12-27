/** Formata uma duração em milissegundos como `m:ss`; `?:??` quando não se sabe. */
export function formatDuration(ms?: number): string {
  if (ms === undefined) return '?:??';
  const totalSeconds = Math.floor(ms / 1000);
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}
