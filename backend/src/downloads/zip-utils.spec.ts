import { sanitizeArchiveName, uniqueArchiveName } from './zip-utils';

describe('sanitizeArchiveName', () => {
  it('strips directory segments to prevent path traversal', () => {
    expect(sanitizeArchiveName('../../etc/passwd.jpg')).toBe('passwd.jpg');
    expect(sanitizeArchiveName('C:\\photos\\IMG_1.jpg')).toBe('IMG_1.jpg');
  });

  it('replaces characters that are unsafe in entry names', () => {
    expect(sanitizeArchiveName('a:b*c?.jpg')).toBe('a_b_c_.jpg');
  });

  it('falls back to a default name when nothing usable remains', () => {
    expect(sanitizeArchiveName('...')).toBe('photo.jpg');
    expect(sanitizeArchiveName('')).toBe('photo.jpg');
  });
});

describe('uniqueArchiveName', () => {
  it('keeps the first occurrence unchanged and suffixes duplicates', () => {
    const used = new Set<string>();
    expect(uniqueArchiveName('IMG.jpg', used)).toBe('IMG.jpg');
    expect(uniqueArchiveName('IMG.jpg', used)).toBe('IMG (2).jpg');
    expect(uniqueArchiveName('IMG.jpg', used)).toBe('IMG (3).jpg');
  });

  it('treats names case-insensitively, as Windows file systems do', () => {
    const used = new Set<string>();
    expect(uniqueArchiveName('Party.JPG', used)).toBe('Party.JPG');
    expect(uniqueArchiveName('party.jpg', used)).toBe('party (2).jpg');
  });

  it('handles names without an extension', () => {
    const used = new Set<string>();
    expect(uniqueArchiveName('photo', used)).toBe('photo');
    expect(uniqueArchiveName('photo', used)).toBe('photo (2)');
  });
});
