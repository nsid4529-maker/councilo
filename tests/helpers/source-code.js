// Locate source fragments by tokens, not layout; keep quoted data and executable handlers intact.
const quotePattern = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export function codePattern(fragment) {
  const tokens = fragment.match(/'(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`|[A-Za-z_$][\w$]*|\d+(?:\.\d+)?|[^\s]/g) || [];
  return new RegExp(tokens.map(quotePattern).join('\\s*'));
}
export function codeIndex(source, fragment, from = 0) {
  const pattern = codePattern(fragment);
  const boundary = /^\s+\S/.test(fragment) ? new RegExp('^[ \\t]*' + pattern.source, 'm') : pattern;
  const index = source.slice(from).search(boundary);
  if (index < 0) throw new Error(`Source boundary not found: ${fragment}`);
  return from + index;
}
export const codeIncludes = (source, fragment) => codePattern(fragment).test(source);
// Test harnesses run actual handlers in a controlled VM. Multiline ESM imports are removed only here.
export const stripImports = source => source.replace(/^import\s[\s\S]*?;\s*/gm, '');
