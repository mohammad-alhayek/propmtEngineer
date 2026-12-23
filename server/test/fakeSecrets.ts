// Synthetic, never-valid values in the shape of real credentials. They are assembled at run time so
// that no key-shaped literal is committed (and no scanner, ours or a host's, flags the repository).
const letters = 'abcdefghij'.repeat(5);

export const FAKE = {
  google: `AI${'za'}${letters.slice(0, 35)}`,
  googleAuth: `A${'Q.'}${letters.slice(0, 40)}`,
  sk: `s${'k-'}${letters.slice(0, 32)}`,
  github: `gh${'p_'}${letters.slice(0, 36)}`,
  pem: `-----BEGIN RSA ${'PRIVATE'} KEY-----`,
  assignment: `API_${'KEY'} = "${letters.slice(0, 24)}"`,
};
