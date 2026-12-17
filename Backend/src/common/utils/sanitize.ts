/**
 * Strip HTML tags and dangerous content from a string to prevent XSS.
 * Preserves plain text, unicode, and emojis.
 */
export function stripHtml(input: string): string {
  const decoded = input
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#x27;/g, "'");

  return decoded
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '') // strip script blocks
    .replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '') // strip style blocks
    .replace(/<\/?[a-zA-Z][^>]*>/g, '') // strip real HTML tags only
    .trim();
}
