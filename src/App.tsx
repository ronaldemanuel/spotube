import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';
import { Notice } from './components/Notice';
import { UrlForm } from './components/UrlForm';
import { MatchProgress } from './components/MatchProgress';
import { ReviewList } from './components/review/ReviewList';
import { CreateProgress } from './components/create/CreateProgress';
import { PlaylistForm } from './components/create/PlaylistForm';
import { ResultSummary } from './components/create/ResultSummary';
import { ResumeBanner } from './components/create/ResumeBanner';
import { useConversion, type ConversionDeps } from './hooks/useConversion';
import { readGoogleClientId } from './lib/config';
import { DAILY_QUOTA, estimateUnits } from './lib/quota';
import { selectErrorIndices, selectIncluded, type ConversionState } from './state/conversion';

export type AppProps = { deps?: ConversionDeps; googleConfigured?: boolean };

const defaultGoogleConfigured = readGoogleClientId() !== '';

const NOTICE_CONFIG = 'Dá para converter e revisar, mas criar a playlist exige configurar o Client ID do Google (ver README).';

/** Chave do passo para mover o foco; input e loading compartilham a chave para o UrlForm não remontar. */
function stepKeyOf(state: ConversionState): string {
  switch (state.step) {
    case 'input':
    case 'loading':
      return 'input';
    case 'creating':
      return state.pauseReason ? 'creating:paused' : 'creating';
    default:
      return state.step;
  }
}

export function App({ deps, googleConfigured = defaultGoogleConfigured }: AppProps) {
  const conversion = useConversion(deps);
  const { state, savedJob } = conversion;
  const mainRef = useRef<HTMLElement>(null);
  const lastStepKey = useRef<string | null>(null);
  const stepKey = stepKeyOf(state);

  // Ao trocar de passo, o foco vai para o título do novo passo (leitores de tela anunciam a mudança).
  useEffect(() => {
    const previous = lastStepKey.current;
    lastStepKey.current = stepKey;
    // Na primeira renderização não há troca de passo; no StrictMode o segundo disparo cai aqui também.
    if (previous === null || previous === stepKey) return;
    const heading = mainRef.current?.querySelector('h2');
    if (!heading) return;
    heading.setAttribute('tabindex', '-1');
    heading.focus();
  }, [stepKey]);

  let content: ReactNode;
  switch (state.step) {
    case 'input':
    case 'loading':
      content = (
        <>
          {savedJob && (
            <ResumeBanner job={savedJob} onResume={conversion.resumeSaved} onDiscard={conversion.discardSaved} />
          )}
          {state.step === 'input' && state.error && <Notice tone="error">{state.error.message}</Notice>}
          <section className="hero">
            <h2>Converter uma playlist</h2>
            <p>Cole o link de uma playlist do Spotify para criar a playlist no YouTube.</p>
            <UrlForm
              onSubmit={conversion.submit}
              busy={state.step === 'loading'}
              initialValue={conversion.lastUrl}
            />
          </section>
          {!googleConfigured && <Notice tone="info">{NOTICE_CONFIG}</Notice>}
        </>
      );
      break;

    case 'matching':
      content = (
        <>
          <MatchProgress
            playlistName={state.playlist.name}
            completed={state.completed}
            total={state.playlist.tracks.length}
            onCancel={conversion.cancel}
          />
          <p className="muted">
            As buscas são feitas devagar de propósito (cerca de 1 faixa por segundo) para o YouTube não bloquear.
          </p>
        </>
      );
      break;

    case 'review': {
      const { playlist, results, removed, retrying } = state;
      const errorIndices = selectErrorIndices(results, removed);
      const firstError = results[0]?.error;
      const allFailed = results.length > 0 && errorIndices.length === results.length;
      const trackCount = selectIncluded(results, removed).length;
      content = (
        <>
          <h2>Revise as faixas</h2>
          <p className="muted">{playlist.name}</p>
          {playlist.possiblyTruncated && (
            <Notice tone="warning">
              O Spotify só mostra as 100 primeiras faixas: esta playlist pode ter mais, e elas ficaram de fora.
            </Notice>
          )}
          {allFailed && firstError !== undefined && (
            <Notice
              tone="error"
              action={retrying ? undefined : { label: 'Tentar todas de novo', onClick: conversion.retryErrors }}
            >
              {firstError}
            </Notice>
          )}
          <ReviewList
            results={results}
            removed={removed}
            retrying={retrying}
            onSelectCandidate={conversion.selectCandidate}
            onToggleRemoved={conversion.toggleRemoved}
            onRetryErrors={conversion.retryErrors}
          />
          {savedJob && (
            <Notice tone="warning">
              {`Há uma criação não terminada (“${savedJob.draft.title}”). Criar esta playlist substitui o progresso salvo dela.`}
            </Notice>
          )}
          {!googleConfigured && <Notice tone="info">{NOTICE_CONFIG}</Notice>}
          <PlaylistForm
            key={playlist.id}
            defaultTitle={playlist.name}
            trackCount={trackCount}
            estimatedUnits={estimateUnits(trackCount)}
            dailyLimit={DAILY_QUOTA}
            waiting={retrying}
            onSubmit={conversion.create}
            onBack={conversion.reset}
          />
        </>
      );
      break;
    }

    case 'creating':
      content = (
        <CreateProgress
          job={state.job}
          pauseReason={state.pauseReason}
          onPause={conversion.pause}
          onResume={conversion.resume}
          onRestart={conversion.reset}
        />
      );
      break;

    case 'done':
      content = (
        <ResultSummary
          outcome={state.outcome}
          onRestart={conversion.reset}
          onRetry={savedJob ? conversion.retryFailed : undefined}
        />
      );
      break;
  }

  return (
    <main className="container" ref={mainRef}>
      <header className="app-header">
        <img className="app-logo" src="/logo.svg" alt="" width={880} height={400} />
        <h1 className="app-title">Spotube</h1>
      </header>
      <div className="stack">{content}</div>
    </main>
  );
}
