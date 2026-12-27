import type { ApiErrorCode, PlaylistResponse } from '../../shared/api';
import type { MatchResult } from '../../shared/types';
import type { JobItem, JobOutcome, PauseReason, PlaylistJob } from '../lib/job-types';
import { isIncludable, needsAttention, reviewStatus } from './review-status';

export type ConversionError = { code?: ApiErrorCode; message: string };

export type ConversionState =
  | { step: 'input'; error?: ConversionError }
  | { step: 'loading'; url: string }
  | { step: 'matching'; playlist: PlaylistResponse; completed: number }
  | {
      step: 'review';
      playlist: PlaylistResponse;
      results: MatchResult[];
      removed: ReadonlySet<number>;
      retrying: boolean;
    }
  | { step: 'creating'; job: PlaylistJob; pauseReason?: PauseReason }
  | { step: 'done'; outcome: Extract<JobOutcome, { status: 'done' | 'failed' }> };

export type ConversionAction =
  | { type: 'loadStarted'; url: string }
  | { type: 'playlistLoaded'; playlist: PlaylistResponse }
  | { type: 'failed'; error: ConversionError }
  | { type: 'matchProgress'; completed: number }
  | { type: 'matchCompleted'; results: MatchResult[] }
  | { type: 'candidateSelected'; index: number; videoId: string }
  | { type: 'removalToggled'; index: number }
  | { type: 'retryStarted' }
  | { type: 'retryFinished'; indices: number[]; results: MatchResult[] }
  | { type: 'creationStarted'; job: PlaylistJob }
  | { type: 'jobProgress'; job: PlaylistJob }
  | { type: 'jobSettled'; outcome: JobOutcome }
  | { type: 'jobResumed'; job: PlaylistJob }
  | { type: 'reset' };

export const initialState: ConversionState = { step: 'input' };

function isValidIndex(results: readonly MatchResult[], index: number): boolean {
  return Number.isInteger(index) && index >= 0 && index < results.length;
}

export function conversionReducer(state: ConversionState, action: ConversionAction): ConversionState {
  switch (action.type) {
    case 'loadStarted':
      if (state.step !== 'input') return state;
      return { step: 'loading', url: action.url };

    case 'playlistLoaded': {
      if (state.step !== 'loading') return state;
      if (action.playlist.tracks.length === 0) {
        return { step: 'input', error: { message: 'Essa playlist não tem faixas.' } };
      }
      return { step: 'matching', playlist: action.playlist, completed: 0 };
    }

    case 'failed':
      if (state.step !== 'loading' && state.step !== 'matching') return state;
      return { step: 'input', error: action.error };

    case 'matchProgress':
      if (state.step !== 'matching') return state;
      return { ...state, completed: action.completed };

    case 'matchCompleted':
      if (state.step !== 'matching') return state;
      return {
        step: 'review',
        playlist: state.playlist,
        results: action.results.slice(),
        removed: new Set<number>(),
        retrying: false,
      };

    case 'candidateSelected': {
      if (state.step !== 'review') return state;
      const { index, videoId } = action;
      if (!isValidIndex(state.results, index)) return state;
      const current = state.results[index];
      if (current === undefined) return state;
      const candidate = current.candidates.find((c) => c.videoId === videoId);
      if (candidate === undefined) return state;

      const results = state.results.slice();
      results[index] = {
        ...current,
        best: candidate,
        confidence: Math.min(1, Math.max(0, candidate.score)),
        resolvedBy: 'user',
      };
      return { ...state, results };
    }

    case 'removalToggled': {
      if (state.step !== 'review') return state;
      if (!isValidIndex(state.results, action.index)) return state;
      const removed = new Set(state.removed);
      if (removed.has(action.index)) {
        removed.delete(action.index);
      } else {
        removed.add(action.index);
      }
      return { ...state, removed };
    }

    case 'retryStarted':
      if (state.step !== 'review' || state.retrying) return state;
      return { ...state, retrying: true };

    case 'retryFinished': {
      if (state.step !== 'review' || !state.retrying) return state;
      if (!action.indices.every((index) => isValidIndex(state.results, index))) return state;

      const results = state.results.slice();
      action.indices.forEach((index, k) => {
        const current = results[index];
        const fresh = action.results[k];
        if (current !== undefined && current.error !== undefined && fresh !== undefined) {
          results[index] = fresh;
        }
      });
      return { ...state, results, retrying: false };
    }

    case 'creationStarted':
      if (state.step !== 'review' || state.retrying) return state;
      return { step: 'creating', job: action.job };

    case 'jobProgress':
      if (state.step !== 'creating') return state;
      return { ...state, job: action.job };

    case 'jobSettled': {
      if (state.step !== 'creating') return state;
      const { outcome } = action;
      if (outcome.status === 'paused') {
        return { step: 'creating', job: outcome.job, pauseReason: outcome.reason };
      }
      return { step: 'done', outcome };
    }

    case 'jobResumed': {
      if (state.step === 'input') return { step: 'creating', job: action.job };
      if (state.step === 'creating' && state.pauseReason !== undefined) {
        return { step: 'creating', job: action.job };
      }
      if (state.step === 'done' && state.outcome.status === 'failed') {
        return { step: 'creating', job: action.job };
      }
      return state;
    }

    case 'reset':
      return initialState;

    default:
      return state;
  }
}

export type IncludedTrack = { index: number; result: MatchResult; videoId: string };

export function selectIncluded(results: readonly MatchResult[], removed: ReadonlySet<number>): IncludedTrack[] {
  const included: IncludedTrack[] = [];
  results.forEach((result, index) => {
    const best = result.best;
    if (best === undefined || removed.has(index)) return;
    if (!isIncludable(reviewStatus(result))) return;
    included.push({ index, result, videoId: best.videoId });
  });
  return included;
}

export type Counts = { total: number; included: number; removed: number; attention: number; errors: number };

export function selectCounts(results: readonly MatchResult[], removed: ReadonlySet<number>): Counts {
  let removedCount = 0;
  let attention = 0;
  let errors = 0;
  results.forEach((result, index) => {
    if (removed.has(index)) {
      removedCount += 1;
      return;
    }
    const status = reviewStatus(result);
    if (status === 'error') errors += 1;
    if (needsAttention(status)) attention += 1;
  });
  return {
    total: results.length,
    included: selectIncluded(results, removed).length,
    removed: removedCount,
    attention,
    errors,
  };
}

export function selectErrorIndices(results: readonly MatchResult[], removed: ReadonlySet<number>): number[] {
  const indices: number[] = [];
  results.forEach((result, index) => {
    if (!removed.has(index) && reviewStatus(result) === 'error') indices.push(index);
  });
  return indices;
}

export function toJobItems(results: readonly MatchResult[], removed: ReadonlySet<number>): JobItem[] {
  return selectIncluded(results, removed).map(({ result, videoId }) => {
    const { title, artists } = result.track;
    const label = artists.length > 0 ? `${artists.join(', ')} – ${title}` : title;
    return { videoId, label };
  });
}
