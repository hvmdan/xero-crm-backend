/** Parses a comma-separated origin list consistently for HTTP CORS and WebSocket CORS. */
export function parseAllowedOrigins(value: string | undefined): string[] {
  if (!value) return [];
  return value
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);
}
