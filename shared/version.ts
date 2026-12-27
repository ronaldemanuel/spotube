export type VersionTag =
  | 'live'
  | 'remix'
  | 'acoustic'
  | 'remaster'
  | 'radio_edit'
  | 'sped_up'
  | 'slowed'
  | 'instrumental'
  | 'cover'
  | 'karaoke'
  | 'demo'
  | 're_recorded';

const BRACKETED = /[([]([^)\]]*)[)\]]/g;
const SUFFIX_SEPARATOR = / [-–—] /;

// "live" no fim só conta depois de palavras de gravação: "Long Live" é nome de música.
const LIVE_SEGMENT =
  /^live\s*(?:$|at\b|in\b|on\b|from\b|version\b|[&/,;]|\d)|\b(?:mtv|bbc|session|sessions|\d{4}) live$|ao vivo|en vivo|unplugged|live at |live on |live from /;
const COVER_SEGMENT = /^cover$|^cover (?:by|version)\b|\bcover$/;

const SEGMENT_RULES: ReadonlyArray<readonly [VersionTag, RegExp]> = [
  ['live', LIVE_SEGMENT],
  ['remix', /\bremix(?:ed)?\b/],
  ['acoustic', /\bacoustic\b|\bacustic[oa]\b/],
  ['remaster', /\bremaster(?:ed)?\b|\bremasterizad[oa]\b/],
  ['radio_edit', /\bradio edit\b/],
  ['sped_up', /\b(?:sped|speed) up\b/],
  ['slowed', /\bslowed\b/],
  ['instrumental', /\binstrumental\b/],
  ['karaoke', /\bkaraoke\b/],
  ['cover', COVER_SEGMENT],
  ['demo', /\bdemo\b/],
  // "(Taylor's Version)" também é regravação: não é a mesma faixa que a original.
  ['re_recorded', /\bre-?\s?record(?:ed|ing)\b|\bregravacao\b|\btaylor['’]?s version\b/],
];

// Só valem com texto antes: um título que é apenas "Ao Vivo" ou "Karaoke" não é versão.
const TAIL_RULES: ReadonlyArray<readonly [VersionTag, RegExp]> = [
  ['live', /\S\s+ao vivo$/],
  ['live', /\S[\s/]+live (?:at|in|on) \S/],
  ['karaoke', /\S\s+karaoke(?: version)?$/],
  ['sped_up', /\S\s+sped up$/],
  ['slowed', /\S\s+slowed(?: \+ reverb)?$/],
];

function normalize(title: string): string {
  return title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function addSegmentTags(segment: string, found: Set<VersionTag>): void {
  const trimmed = segment.trim();
  for (const [tag, pattern] of SEGMENT_RULES) {
    if (pattern.test(trimmed)) {
      found.add(tag);
    }
  }
}

export function extractVersions(title: string): Set<VersionTag> {
  const text = normalize(title);
  const found = new Set<VersionTag>();

  for (const [, content] of text.matchAll(BRACKETED)) {
    if (content !== undefined) {
      addSegmentTags(content, found);
    }
  }

  // O texto antes do primeiro separador é o título em si, não um sufixo.
  const [, ...suffixes] = text.split(SUFFIX_SEPARATOR);
  for (const suffix of suffixes) {
    addSegmentTags(suffix, found);
  }

  for (const [tag, pattern] of TAIL_RULES) {
    if (pattern.test(text)) {
      found.add(tag);
    }
  }

  return found;
}
