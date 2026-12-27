import { z } from 'zod';
import type { JobStorage, PlaylistJob } from './job-types';

const STORAGE_KEY = 'spotube:job:v1';

const playlistJobSchema = z.object({
  version: z.literal(1),
  createdAt: z.string(),
  draft: z.object({
    title: z.string(),
    description: z.string(),
    privacy: z.enum(['private', 'unlisted', 'public']),
  }),
  items: z.array(z.object({ videoId: z.string(), label: z.string() })),
  playlistId: z.string().optional(),
  nextIndex: z.number().int().min(0),
  skipped: z.array(
    z.object({
      index: z.number().int().min(0),
      label: z.string(),
      reason: z.string(),
    }),
  ),
});

/**
 * Acessar `window.localStorage` pode lançar (modo privado, política do navegador),
 * então a resolução fica dentro das operações que já estão protegidas por try.
 */
function resolveStorage(storage: Storage | undefined): Storage {
  return storage ?? window.localStorage;
}

export function createJobStorage(storage?: Storage): JobStorage {
  return {
    load() {
      try {
        const raw = resolveStorage(storage).getItem(STORAGE_KEY);
        if (raw === null) return null;

        const parsed = playlistJobSchema.safeParse(JSON.parse(raw));
        if (!parsed.success) return null;

        const job: PlaylistJob = parsed.data;
        if (job.nextIndex > job.items.length) return null;
        return job;
      } catch {
        return null;
      }
    },

    save(job) {
      try {
        resolveStorage(storage).setItem(STORAGE_KEY, JSON.stringify(job));
      } catch {
        // Sem armazenamento disponível o job só vive em memória; não é fatal.
      }
    },

    clear() {
      try {
        resolveStorage(storage).removeItem(STORAGE_KEY);
      } catch {
        // Nada a remover se o armazenamento está indisponível.
      }
    },
  };
}
