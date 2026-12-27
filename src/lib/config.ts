/**
 * Client ID do Google. No container, o servidor preenche a meta do `index.html` ao iniciar, então
 * a mesma imagem serve para qualquer configuração; no `pnpm dev`, o valor vem do `.env.local`.
 */
export function readGoogleClientId(
  doc: Document = document,
  fallback: string | undefined = import.meta.env.VITE_GOOGLE_CLIENT_ID,
): string {
  const fromMeta = doc.querySelector<HTMLMetaElement>('meta[name="google-client-id"]')?.content.trim();
  return fromMeta || (fallback?.trim() ?? '');
}
