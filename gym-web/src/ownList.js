// The email addresses in some pasted text, a line or a comma or a spreadsheet at a time: each once, in
// small letters, without what's round it (<ana@x.com>, 'ana@x.com')
const ADDRESS = /[\p{L}\p{N}.!#$%&'*+^_~-]+@[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+/gu;

// Admin's own list of people to email, split into who still can be and who said stop (AdminMarketing.jsx)
export default function splitOwnList(text, optedOut) {
  const stopped = new Set(optedOut.map((a) => a.email.toLowerCase()));
  const found = (text.toLowerCase().match(ADDRESS) ?? []).map((a) =>
    a.replace(/^[^\p{L}\p{N}_]+/u, ''),
  );
  const all = [...new Set(found)];
  return { ok: all.filter((a) => !stopped.has(a)), out: all.filter((a) => stopped.has(a)) };
}
