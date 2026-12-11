const INVALID_NAME_CHARS = /[\\/:*?"<>|\u0000-\u001f]/g;
const MAX_NAME_LENGTH = 200;

/** Strip path segments and characters that are unsafe in archive entry names. */
export function sanitizeArchiveName(fileName: string): string {
  const leaf = fileName.split(/[\\/]/).pop() ?? '';
  const cleaned = leaf.replace(INVALID_NAME_CHARS, '_').replace(/^\.+/, '').trim();
  if (cleaned.length === 0) return 'photo.jpg';
  return cleaned.slice(0, MAX_NAME_LENGTH);
}

/**
 * Return an archive entry name that is unique within `used`. Comparison is
 * case-insensitive because Windows file systems treat "A.jpg" and "a.jpg" as one.
 * Duplicates become "name (2).jpg", "name (3).jpg", and so on.
 */
export function uniqueArchiveName(fileName: string, used: Set<string>): string {
  const safe = sanitizeArchiveName(fileName);
  const dot = safe.lastIndexOf('.');
  const base = dot > 0 ? safe.slice(0, dot) : safe;
  const ext = dot > 0 ? safe.slice(dot) : '';

  let candidate = safe;
  let counter = 2;
  while (used.has(candidate.toLowerCase())) {
    candidate = `${base} (${counter})${ext}`;
    counter += 1;
  }
  used.add(candidate.toLowerCase());
  return candidate;
}
