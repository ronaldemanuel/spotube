import { describe, expect, it } from 'vitest';
import { extractVersions, type VersionTag } from './version.js';

function tags(...values: VersionTag[]): Set<VersionTag> {
  return new Set(values);
}

describe('extractVersions', () => {
  describe('títulos sem versão', () => {
    it.each([
      'Live Forever',
      'Oasis - Live Forever',
      'Live and Let Die',
      'Taylor Swift - Long Live',
      'Cover Me Up',
      'Ao Vivo e a Cores',
      'Acoustic',
      'Instrumental',
      'Ao Vivo',
      'Karaoke',
      "Taylor's Version",
      '(I Just) Died In Your Arms',
    ])('não detecta versão em "%s"', (title) => {
      expect(extractVersions(title)).toEqual(tags());
    });
  });

  describe('ao vivo', () => {
    it.each([
      'Tempo Perdido - Ao Vivo',
      'Tempo Perdido (Ao Vivo)',
      'Tempo Perdido (Live)',
      'Tempo Perdido ao vivo',
      'About A Girl - Live',
      'Rape Me (Live & Loud)',
      'About A Girl (Live On MTV Unplugged, 1993 / Unedited)',
      'About A Girl 1993/Live On MTV Unplugged',
    ])('detecta live em "%s"', (title) => {
      expect(extractVersions(title)).toEqual(tags('live'));
    });
  });

  describe('remix e remaster', () => {
    it('detecta remix e remaster no mesmo título', () => {
      expect(
        extractVersions(
          'Hungry Like the Wolf (US Remix) [2009 Remaster] (US Remix; 2009 Remaster)',
        ),
      ).toEqual(tags('remix', 'remaster'));
    });

    it('detecta remaster em sufixo', () => {
      expect(extractVersions('Hungry Like the Wolf - 2009 Remaster')).toEqual(
        tags('remaster'),
      );
    });

    it('detecta remaster em sufixo com ano antes', () => {
      expect(extractVersions('In the Air Tonight - 2015 Remaster')).toEqual(
        tags('remaster'),
      );
    });

    it('detecta remasterizado em português', () => {
      expect(extractVersions('Faroeste (Remasterizada)')).toEqual(
        tags('remaster'),
      );
    });
  });

  describe('acoustic', () => {
    it('detecta versão acústica entre parênteses, sem acento', () => {
      expect(extractVersions('Música (Versão Acústica)')).toEqual(
        tags('acoustic'),
      );
    });

    it('detecta acoustic em sufixo', () => {
      expect(extractVersions('Música - Acoustic')).toEqual(tags('acoustic'));
    });
  });

  describe('sped up e slowed', () => {
    it('detecta sped up entre parênteses', () => {
      expect(extractVersions('see you again (sped up)')).toEqual(
        tags('sped_up'),
      );
    });

    it('detecta sped up no fim do título solto', () => {
      expect(extractVersions('See You Again sped up')).toEqual(
        tags('sped_up'),
      );
    });

    it('detecta slowed + reverb no fim do título solto', () => {
      expect(extractVersions('Mariah slowed + reverb')).toEqual(
        tags('slowed'),
      );
    });

    it('detecta slowed entre parênteses', () => {
      expect(extractVersions('Mariah (slowed + reverb)')).toEqual(
        tags('slowed'),
      );
    });
  });

  describe('outras versões', () => {
    it('detecta radio edit', () => {
      expect(extractVersions('Song (Radio Edit)')).toEqual(tags('radio_edit'));
    });

    it('detecta instrumental', () => {
      expect(extractVersions('Song (Instrumental)')).toEqual(
        tags('instrumental'),
      );
    });

    it('detecta karaokê com acento', () => {
      expect(extractVersions('Song (Karaokê)')).toEqual(tags('karaoke'));
    });

    it('detecta karaoke version no fim do título solto', () => {
      expect(extractVersions('Tempo Perdido karaoke version')).toEqual(
        tags('karaoke'),
      );
    });

    it('detecta demo em sufixo', () => {
      expect(extractVersions('Song - Demo')).toEqual(tags('demo'));
    });

    it('detecta cover em sufixo', () => {
      expect(extractVersions('Música - Judas cover')).toEqual(tags('cover'));
    });

    it('detecta cover by entre parênteses', () => {
      expect(extractVersions('Música (cover by Fulano)')).toEqual(
        tags('cover'),
      );
    });

    it('detecta remix em sufixo', () => {
      expect(extractVersions('Song - Remixed')).toEqual(tags('remix'));
    });
  });

  describe('combinações', () => {
    it('detecta live e acoustic em títulos diferentes', () => {
      expect(extractVersions('Song (Live) - Acoustic Version')).toEqual(
        tags('live', 'acoustic'),
      );
    });
  });
});

it.each(["Love Story (Taylor's Version)", 'Song (Re-Recorded)', 'Música - Regravação'])(
  'detecta regravação em "%s"',
  (title) => {
    expect([...extractVersions(title)]).toEqual(['re_recorded']);
  },
);
