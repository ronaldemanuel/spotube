import type { Page } from '@playwright/test';
import { test, expect, convert, makeTracks, makeResult, LINK } from './support.js';
import type { World } from './support.js';

const BLOCKED_MESSAGE = 'O YouTube Music bloqueou as buscas. Espere alguns minutos.';

/** IDs de vídeo esperados para as faixas 1..n: `vid-1`, `vid-2`, ... */
function videoIds(count: number): string[] {
  return Array.from({ length: count }, (_, i) => `vid-${i + 1}`);
}

/** Confere que a playlist foi criada uma única vez, sem duplicatas, com os vídeos esperados e em ordem. */
function expectSingleCopy(world: World, expected: string[]): void {
  expect(world.playlists, 'playlists criadas').toHaveLength(1);
  const videoIdsInPlaylist = world.playlists[0]?.videoIds ?? [];
  expect(new Set(videoIdsInPlaylist).size, 'videoIds duplicados na playlist').toBe(videoIdsInPlaylist.length);
  expect(videoIdsInPlaylist).toEqual(expected);
  expect(world.inserted).toEqual(expected);
}

async function startCreation(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Criar playlist', exact: true }).click();
}

test('link inválido mostra erro no campo e não chama a API', async ({ page, world }) => {
  await page.goto('/');
  await page.getByRole('textbox', { name: 'Link da playlist do Spotify' }).fill('https://exemplo.com/x');
  await page.getByRole('button', { name: 'Converter', exact: true }).click();

  await expect(page.getByText(/Esse link não é de uma playlist do Spotify/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Link da playlist do Spotify' })).toHaveAttribute(
    'aria-invalid',
    'true',
  );
  expect(world.playlistRequests).toBe(0);
  expect(world.matchRequests).toHaveLength(0);
});

test('playlist 404 mostra o alerta e preserva o link no campo', async ({ page, world }) => {
  const message = 'Playlist não encontrada ou privada.';
  world.playlistFailure = { status: 404, code: 'not_found', message };

  await page.goto('/');
  const input = page.getByRole('textbox', { name: 'Link da playlist do Spotify' });
  await input.fill(LINK);
  await page.getByRole('button', { name: 'Converter', exact: true }).click();

  await expect(page.getByRole('alert')).toContainText(message);
  await expect(input).toHaveValue(LINK);
  expect(world.playlistRequests).toBe(1);
  expect(world.matchRequests).toHaveLength(0);
});

test('possiblyTruncated mostra o aviso das 100 primeiras faixas na revisão', async ({ page, world }) => {
  world.possiblyTruncated = true;

  await convert(page);

  await expect(page.getByText(/O Spotify só mostra as 100 primeiras faixas/)).toBeVisible();
});

test('faixa com erro é repetida sozinha e passa a entrar na playlist', async ({ page, world }) => {
  world.match = (tracks, call) =>
    tracks.map((track) => (call === 1 && track.title === 'Música 2' ? makeResult(track, 'error') : makeResult(track)));

  await convert(page);
  await expect(page.getByText('2 de 3 faixas entram na playlist')).toBeVisible();

  await page.getByRole('button', { name: 'Tentar de novo (1)', exact: true }).click();

  await expect(page.getByText('3 de 3 faixas entram na playlist')).toBeVisible();
  expect(world.matchRequests.map((batch) => batch.map((track) => track.title))).toEqual([
    ['Música 1', 'Música 2', 'Música 3'],
    ['Música 2'],
  ]);

  await startCreation(page);
  await expect(page.getByRole('heading', { name: 'Playlist criada' })).toBeVisible();
  expectSingleCopy(world, videoIds(3));
});

test('busca bloqueada no meio: as faixas restantes ficam com a mensagem e não são enviadas', async ({
  page,
  world,
}) => {
  world.tracks = makeTracks(12);
  world.match = (tracks, call) =>
    call === 1
      ? tracks.map((track) => makeResult(track))
      : { status: 502, code: 'upstream_blocked', message: BLOCKED_MESSAGE };

  await convert(page);

  await expect(page.getByText('5 de 12 faixas entram na playlist')).toBeVisible();
  await expect(page.getByText(BLOCKED_MESSAGE)).toHaveCount(7);
  expect(world.matchRequests.map((batch) => batch.length)).toEqual([5, 5]);
});

test('cota esgotada no meio pausa, sobrevive a recarregar e conclui ao retomar', async ({ page, world }) => {
  world.tracks = makeTracks(4);
  world.onInsert = (_videoId, attempt) => (attempt === 3 ? { status: 403, reason: 'quotaExceeded' } : 'ok');

  await convert(page);
  await startCreation(page);
  await expect(page.getByRole('alert')).toContainText('A cota diária do YouTube acabou');

  await page.reload();
  await expect(page.getByRole('button', { name: 'Retomar', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Retomar', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Playlist criada' })).toBeVisible();
  expectSingleCopy(world, videoIds(4));
});

test('aba recarregada entre o insert e o save não duplica vídeos', async ({ page, world }) => {
  page.on('dialog', (dialog) => {
    void dialog.accept();
  });
  world.onInsert = (_videoId, attempt) => (attempt === 2 ? 'hang' : 'ok');

  await convert(page);
  await startCreation(page);
  await expect.poll(() => world.inserted.length).toBe(2);

  await page.reload();
  await expect(page.getByRole('button', { name: 'Retomar', exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Retomar', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Playlist criada' })).toBeVisible();
  expectSingleCopy(world, videoIds(3));
});

test('popup do Google bloqueado pausa com aviso e conclui depois de reconectar', async ({ page, world }) => {
  world.googleReplies = ['popup_blocked'];

  await convert(page);
  await startCreation(page);
  await expect(page.getByRole('alert')).toContainText('Você precisa reconectar sua conta Google');

  await page.getByRole('button', { name: 'Reconectar', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Playlist criada' })).toBeVisible();
  expectSingleCopy(world, videoIds(3));
});

test('401 no meio renova o token sozinho e conclui sem duplicar', async ({ page, world }) => {
  world.onInsert = (_videoId, attempt) => (attempt === 2 ? { status: 401, reason: 'authError' } : 'ok');

  await convert(page);
  await startCreation(page);

  await expect(page.getByRole('heading', { name: 'Playlist criada' })).toBeVisible();
  expect(world.tokensIssued).toBe(2);
  expectSingleCopy(world, videoIds(3));
});

test('vídeo indisponível é pulado e aparece em Puladas', async ({ page, world }) => {
  world.onInsert = (videoId) => (videoId === 'vid-2' ? { status: 404, reason: 'videoNotFound' } : 'ok');

  await convert(page);
  await startCreation(page);

  await expect(page.getByRole('heading', { name: 'Playlist criada' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Puladas' })).toBeVisible();
  await expect(page.locator('.skipped-list')).toContainText('Música 2');
  expectSingleCopy(world, ['vid-1', 'vid-3']);
});
