import { useCallback, useEffect, useLayoutEffect, useReducer, useRef, useState } from 'react';
import { fetchPlaylist, matchTracks, ApiRequestError } from '../lib/api';
import { matchInBatches } from '../lib/match-batches';
import { createJob, runJob } from '../lib/playlist-job';
import { readGoogleClientId } from '../lib/config';
import { createGoogleAuth } from '../lib/google-auth';
import { createJobStorage } from '../lib/job-storage';
import { createYouTubeClient } from '../lib/youtube';
import type {
  GoogleAuth,
  JobOutcome,
  JobStorage,
  PlaylistDraft,
  PlaylistJob,
  YouTubeClient,
} from '../lib/job-types';
import type { PlaylistResponse } from '../../shared/api';
import type { MatchResult, Track } from '../../shared/types';
import {
  conversionReducer,
  initialState,
  selectErrorIndices,
  toJobItems,
  type ConversionError,
  type ConversionState,
} from '../state/conversion';

export type ConversionDeps = {
  fetchPlaylist: (url: string, signal?: AbortSignal) => Promise<PlaylistResponse>;
  matchTracks: (tracks: Track[], signal?: AbortSignal) => Promise<MatchResult[]>;
  auth: GoogleAuth;
  youtube: YouTubeClient;
  storage: JobStorage;
};

export type Conversion = {
  state: ConversionState;
  /** Último link enviado ('' depois de reset). */
  lastUrl: string;
  /** Espelho em estado React de storage.load(). */
  savedJob: PlaylistJob | null;
  submit: (url: string) => void;
  /** loading/matching: aborta e volta a input, mantendo lastUrl. */
  cancel: () => void;
  /** Volta a input, limpa lastUrl e aborta o que houver; NÃO apaga o job salvo. */
  reset: () => void;
  selectCandidate: (index: number, videoId: string) => void;
  toggleRemoved: (index: number) => void;
  retryErrors: () => void;
  create: (draft: PlaylistDraft) => void;
  pause: () => void;
  /** Criação pausada (Continuar/Reconectar/Tentar de novo). */
  resume: () => void;
  /** Banner "Retomar". */
  resumeSaved: () => void;
  /** Passo done com status failed. */
  retryFailed: () => void;
  /** storage.clear() + savedJob = null. */
  discardSaved: () => void;
};

const GENERIC_ERROR_MESSAGE = 'Algo deu errado. Tente de novo.';

const defaultDeps: ConversionDeps = {
  fetchPlaylist,
  matchTracks,
  auth: createGoogleAuth(readGoogleClientId()),
  youtube: createYouTubeClient(),
  storage: createJobStorage(),
};

function toConversionError(error: unknown): ConversionError {
  if (error instanceof ApiRequestError) return { code: error.code, message: error.message };
  return { message: GENERIC_ERROR_MESSAGE };
}

function errorMessage(error: unknown): string {
  return error instanceof Error && error.message !== '' ? error.message : GENERIC_ERROR_MESSAGE;
}

export function useConversion(deps?: ConversionDeps): Conversion {
  const activeDeps = deps ?? defaultDeps;
  const [state, dispatch] = useReducer(conversionReducer, initialState);
  const [lastUrl, setLastUrl] = useState('');
  const [savedJob, setSavedJob] = useState<PlaylistJob | null>(() => activeDeps.storage.load());

  // Os callbacks são estáveis e precisam do estado atual; a ref é atualizada após o commit, não no render.
  const stateRef = useRef<ConversionState>(state);
  useLayoutEffect(() => {
    stateRef.current = state;
  }, [state]);

  const conversionRef = useRef<AbortController | null>(null);
  const creationRef = useRef<AbortController | null>(null);
  // Mantido em ref (não em state) para que o bloqueio valha já no mesmo tick, antes de qualquer re-render.
  const runningRef = useRef(false);

  useEffect(() => {
    return () => {
      conversionRef.current?.abort();
      creationRef.current?.abort();
    };
  }, []);

  const reviewing = state.step === 'review';
  const hasSaved = savedJob !== null;
  const auth = activeDeps.auth;
  useEffect(() => {
    if (reviewing || hasSaved) void auth.preload().catch(() => undefined);
  }, [reviewing, hasSaved, auth]);

  const creatingWithoutPause = state.step === 'creating' && state.pauseReason === undefined;
  useEffect(() => {
    if (!creatingWithoutPause) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [creatingWithoutPause]);

  const submit = useCallback(
    (url: string) => {
      if (stateRef.current.step !== 'input') return;
      conversionRef.current?.abort();
      const controller = new AbortController();
      conversionRef.current = controller;
      const { signal } = controller;
      setLastUrl(url);
      dispatch({ type: 'loadStarted', url });

      void (async () => {
        try {
          const playlist = await activeDeps.fetchPlaylist(url, signal);
          if (signal.aborted) return;
          dispatch({ type: 'playlistLoaded', playlist });
          if (playlist.tracks.length === 0) return;

          const results = await matchInBatches(playlist.tracks, {
            matchBatch: activeDeps.matchTracks,
            signal,
            onProgress: (completed) => {
              if (!signal.aborted) dispatch({ type: 'matchProgress', completed });
            },
          });
          if (signal.aborted) return;
          dispatch({ type: 'matchCompleted', results });
        } catch (error) {
          if (signal.aborted) return;
          dispatch({ type: 'failed', error: toConversionError(error) });
        }
      })();
    },
    [activeDeps],
  );

  const cancel = useCallback(() => {
    const step = stateRef.current.step;
    if (step !== 'loading' && step !== 'matching') return;
    conversionRef.current?.abort();
    conversionRef.current = null;
    dispatch({ type: 'reset' });
    setSavedJob(activeDeps.storage.load());
  }, [activeDeps]);

  const reset = useCallback(() => {
    conversionRef.current?.abort();
    conversionRef.current = null;
    creationRef.current?.abort();
    dispatch({ type: 'reset' });
    setLastUrl('');
    setSavedJob(activeDeps.storage.load());
  }, [activeDeps]);

  const selectCandidate = useCallback((index: number, videoId: string) => {
    dispatch({ type: 'candidateSelected', index, videoId });
  }, []);

  const toggleRemoved = useCallback((index: number) => {
    dispatch({ type: 'removalToggled', index });
  }, []);

  const retryErrors = useCallback(() => {
    const current = stateRef.current;
    if (current.step !== 'review' || current.retrying) return;
    const indices = selectErrorIndices(current.results, current.removed);
    if (indices.length === 0) return;
    const tracks = indices.flatMap((index) => {
      const result = current.results[index];
      return result === undefined ? [] : [result.track];
    });

    conversionRef.current?.abort();
    const controller = new AbortController();
    conversionRef.current = controller;
    const { signal } = controller;
    dispatch({ type: 'retryStarted' });

    void (async () => {
      try {
        const results = await matchInBatches(tracks, { matchBatch: activeDeps.matchTracks, signal });
        if (signal.aborted) return;
        dispatch({ type: 'retryFinished', indices, results });
      } catch {
        if (signal.aborted) return;
        // Sem resultados novos, o reducer só libera `retrying` e mantém as faixas com erro.
        dispatch({ type: 'retryFinished', indices, results: [] });
      }
    })();
  }, [activeDeps]);

  /**
   * Chamado SINCRONAMENTE a partir do clique: nenhum await antes de runJob,
   * senão o navegador bloqueia o popup do Google.
   */
  const run = useCallback(
    (job: PlaylistJob) => {
      if (runningRef.current) return;
      runningRef.current = true;
      const controller = new AbortController();
      creationRef.current = controller;

      const settle = (outcome: JobOutcome) => {
        runningRef.current = false;
        if (creationRef.current === controller) creationRef.current = null;
        dispatch({ type: 'jobSettled', outcome });
        setSavedJob(activeDeps.storage.load());
      };

      runJob(job, {
        youtube: activeDeps.youtube,
        auth: activeDeps.auth,
        storage: activeDeps.storage,
        signal: controller.signal,
        onProgress: (progress) => dispatch({ type: 'jobProgress', job: progress }),
      }).then(settle, (error: unknown) => settle({ status: 'failed', job, message: errorMessage(error) }));
    },
    [activeDeps],
  );

  const create = useCallback(
    (draft: PlaylistDraft) => {
      const current = stateRef.current;
      if (current.step !== 'review' || current.retrying || runningRef.current) return;
      const items = toJobItems(current.results, current.removed);
      if (items.length === 0) return;
      const job = createJob(draft, items);
      dispatch({ type: 'creationStarted', job });
      run(job);
    },
    [run],
  );

  const pause = useCallback(() => {
    creationRef.current?.abort();
  }, []);

  const resume = useCallback(() => {
    const current = stateRef.current;
    if (current.step !== 'creating' || current.pauseReason === undefined || runningRef.current) return;
    dispatch({ type: 'jobResumed', job: current.job });
    run(current.job);
  }, [run]);

  const resumeSaved = useCallback(() => {
    const current = stateRef.current;
    if (current.step !== 'input' && current.step !== 'loading') return;
    if (runningRef.current) return;
    const job = activeDeps.storage.load();
    if (job === null) {
      setSavedJob(null);
      return;
    }
    if (current.step === 'loading') {
      conversionRef.current?.abort();
      conversionRef.current = null;
      setLastUrl('');
      dispatch({ type: 'reset' });
    }
    dispatch({ type: 'jobResumed', job });
    run(job);
  }, [activeDeps, run]);

  const retryFailed = useCallback(() => {
    const current = stateRef.current;
    if (current.step !== 'done' || current.outcome.status !== 'failed') return;
    if (runningRef.current) return;
    const job = current.outcome.job;
    dispatch({ type: 'jobResumed', job });
    run(job);
  }, [run]);

  const discardSaved = useCallback(() => {
    activeDeps.storage.clear();
    setSavedJob(null);
  }, [activeDeps]);

  return {
    state,
    lastUrl,
    savedJob,
    submit,
    cancel,
    reset,
    selectCandidate,
    toggleRemoved,
    retryErrors,
    create,
    pause,
    resume,
    resumeSaved,
    retryFailed,
    discardSaved,
  };
}
