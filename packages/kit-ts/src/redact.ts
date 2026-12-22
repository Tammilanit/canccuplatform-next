/**
 * Log redaction (D13): canccumanager's four patterns, ported as is. Applied to every log line and
 * action output a person reads, so a token a part logged by mistake never reaches a page. kit-py's
 * redact.py holds the same patterns; their tests match.
 */
export const REDACTED = "[redacted]";

const PATTERNS: readonly RegExp[] = [
  /bearer\s+[a-z0-9._~+/=-]{8,}/gi,
  /(token|secret|password|passwd|api[_-]?key|authorization)(["']?\s*[:=]\s*)["']?[^\s"',;]+/gi,
  /https:\/\/discord(app)?\.com\/api\/webhooks\/\S+/gi,
  /[a-z0-9_-]{24,}\.[a-z0-9_-]{6,}\.[a-z0-9_-]{27,}/gi,
];

export function redactLine(line: string): string {
  // replace() with a global regex starts at 0 each call, so the shared patterns keep no state.
  return PATTERNS.reduce((out, pattern) => out.replace(pattern, REDACTED), line);
}

export function redactLines(lines: Iterable<string>): string[] {
  return Array.from(lines, redactLine);
}
