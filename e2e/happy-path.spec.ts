import type { Locator, Page } from '@playwright/test';
import type { Track } from '../shared/types.js';
import { LINK, convert, expect, hasHorizontalScroll, makeResult, makeTracks, test } from './support.js';
import type { Level } from './support.js';

const REVISE_HEADING = 'Revise as faixas';
const LIMITE_TABS = 60;

/** O alvo está com o foco? Lê o documento dono do elemento (sem lib DOM no TS: tipo estrutural). */
function isFocused(target: Locator): Promise<boolean> {
  return target.evaluate((el: { ownerDocument: { activeElement: unknown } }) => el.ownerDocument.activeElement === el);
}

/** Aperta Tab até o alvo ficar focado. Não usa click, fill nem focus. */
async function tabUntilFocused(page: Page, target: Locator, limit = LIMITE_TABS): Promise<void> {
  for (let i = 0; i < limit; i += 1) {
    if (await isFocused(target)) return;
    await page.keyboard.press('Tab');
  }
  expect(await isFocused(target), `o foco não chegou ao alvo em ${limit} Tabs`).toBe(true);
}

async function expectNoHorizontalScroll(page: Page): Promise<void> {
  expect(await hasHorizontalScroll(page)).toBe(false);
}

function longTracks(): Track[] {
  const longWord = 'a'.repeat(80);
  return Array.from({ length: 5 }, (_, i) => {
    const n = i + 1;
    return {
      title: `Música ${n} ${longWord} com um título bem comprido para forçar a quebra de linha`,
      artists: [`Artista ${n} com um nome de artista muito, muito comprido`, 'b'.repeat(80)],
      durationMs: 3_600_000 + n,
    };
  });
}

const LONG_LEVELS: Level[] = ['high', 'medium', 'low', 'none', 'error'];

test('fluxo completo: revisar, trocar vídeo, remover, renomear e criar', async ({ page, world }) => {
  world.tracks = makeTracks(4);
  world.match = (tracks) =>
    tracks.map((track) => makeResult(track, track.title === 'Música 2' ? 'medium' : 'high'));

  await convert(page);

  await page.getByRole('button', { name: 'Trocar vídeo de Música 1', exact: true }).click();
  await page
    .getByRole('list', { name: 'Outros vídeos' })
    .getByRole('button', { name: /\(ao vivo\)/ })
    .click();

  await page.getByRole('button', { name: 'Remover Música 3', exact: true }).click();
  await expect(page.getByText('3 de 4 faixas entram na playlist')).toBeVisible();

  await page.getByRole('textbox', { name: 'Nome', exact: true }).fill('Meu mix');
  await page.getByRole('button', { name: 'Criar playlist', exact: true }).click();

  await expect(page.getByRole('heading', { name: 'Playlist criada' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Abrir no YouTube' })).toHaveAttribute(
    'href',
    'https://www.youtube.com/playlist?list=PL1',
  );

  expect(world.inserted).toEqual(['vid-1-alt', 'vid-2', 'vid-4']);
  expect(world.maxParallelInserts).toBe(1);
  expect(world.insertAttempts).toBe(3);
  expect(world.playlists).toHaveLength(1);
  expect(world.playlists[0]).toEqual({
    id: 'PL1',
    title: 'Meu mix',
    privacy: 'private',
    videoIds: ['vid-1-alt', 'vid-2', 'vid-4'],
  });
});

test('só teclado até a revisão e ativação de um botão da lista', async ({ page, world }) => {
  world.tracks = makeTracks(3);

  await page.goto('/');
  await tabUntilFocused(page, page.getByRole('textbox', { name: 'Link da playlist do Spotify' }));
  await page.keyboard.type(LINK);
  await page.keyboard.press('Enter');

  const heading = page.getByRole('heading', { name: REVISE_HEADING });
  await expect(heading).toBeVisible();
  await expect(heading).toBeFocused();

  const remover = page.getByRole('button', { name: 'Remover Música 1', exact: true });
  await tabUntilFocused(page, remover);
  await page.keyboard.press('Enter');

  await expect(page.getByRole('button', { name: 'Restaurar Música 1', exact: true })).toBeVisible();
  await expect(page.getByText('2 de 3 faixas entram na playlist')).toBeVisible();
});

test('sem rolagem horizontal em 360px em todas as telas', async ({ page, world }) => {
  await page.setViewportSize({ width: 360, height: 740 });
  world.tracks = longTracks();
  world.playlistName = `Playlist ${'com nome muito longo '.repeat(4)}`;
  world.match = (tracks) =>
    tracks.map((track) => makeResult(track, LONG_LEVELS[Number(track.title.split(' ')[1]) - 1] ?? 'high'));

  let release: () => void = () => undefined;
  world.matchGate = new Promise<void>((resolve) => {
    release = () => resolve();
  });

  // Início
  await page.goto('/');
  await expectNoHorizontalScroll(page);

  // Casamento (segurado pelo matchGate)
  await page.getByRole('textbox', { name: 'Link da playlist do Spotify' }).fill(LINK);
  await page.getByRole('button', { name: 'Converter', exact: true }).click();
  await expect(page.getByText('As buscas são feitas devagar')).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Revisão
  release();
  await expect(page.getByRole('heading', { name: REVISE_HEADING })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Revisão com o seletor de candidatos aberto
  await page.getByRole('button', { name: /^Trocar vídeo de Música 1 / }).click();
  const candidatos = page.getByRole('list', { name: 'Outros vídeos' });
  await expect(candidatos).toBeVisible();
  await expectNoHorizontalScroll(page);
  // Escolher o próprio candidato fecha o seletor, sem mudar a faixa.
  await candidatos.getByRole('button').first().click();
  await expect(candidatos).toBeHidden();

  // Criação pausada: a 2ª tentativa de insert recebe cota esgotada.
  world.onInsert = (_videoId, attempt) => (attempt === 2 ? { status: 403, reason: 'quotaExceeded' } : 'ok');
  await page.getByRole('button', { name: 'Criar playlist', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Criação pausada' })).toBeVisible();
  await expectNoHorizontalScroll(page);

  // Resumo
  await page.getByRole('button', { name: 'Continuar', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Playlist criada' })).toBeVisible();
  await expectNoHorizontalScroll(page);
});

test('o texto do link "Abrir no YouTube" continua legível no hover', async ({ page, world }) => {
  await page.emulateMedia({ colorScheme: 'light' });
  world.tracks = makeTracks(1);
  await convert(page);
  await page.getByRole('button', { name: 'Criar playlist', exact: true }).click();

  const link = page.getByRole('link', { name: 'Abrir no YouTube' });
  await link.hover();

  // --on-accent no tema claro; sem a regra de `a.btn-primary:hover` o texto fica da cor do fundo.
  await expect(link).toHaveCSS('color', 'rgb(255, 255, 255)');
});
