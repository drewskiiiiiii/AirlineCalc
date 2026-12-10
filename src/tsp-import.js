/* TSP statement reader. Pure text parsing (no DOM) so it can be tested in Node.
 * Input: the text of a TSP quarterly/annual statement (from PDF or pasted). Output: values found + notes.
 * shortcut: label-based heuristics, not a fixed template; if TSP changes its statement wording, add patterns here. */
(function (root) {
  const MONEY = String.raw`\$?\s?((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})`;
  const num = s => +String(s).replace(/[$,\s]/g, '');
  const first = (text, res) => { for (const re of res) { const m = text.match(re); if (m) return m; } return null; };

  function parseTspStatement(raw) {
    const text = String(raw || '').replace(/ /g, ' ').replace(/[ \t]+/g, ' ');
    const out = { notes: [] };

    // 1) Balances table "Total  <traditional> <roth> <total>" (columns Traditional | Roth | Total) - checked by the sum.
    const rowRe = new RegExp(String.raw`(?:^|\n)\s*(?:Total|Ending balance|Account balance)[^\n\d$]{0,30}` + MONEY + String.raw`\s+` + MONEY + String.raw`\s+` + MONEY, 'gi');
    let m;
    while ((m = rowRe.exec(text))) {
      const [a, b, c] = [num(m[1]), num(m[2]), num(m[3])];
      if (Math.abs(a + b - c) <= 1) { out.tspTrad = a; out.tspRoth = b; out.total = c; break; }
    }
    // 2) Labeled balances.
    const lab = (words) => first(text, words.map(w => new RegExp(w + String.raw`[^\n\d$%]{0,40}` + MONEY, 'i')));
    if (out.tspTrad == null) { const t = lab([String.raw`Traditional\s+(?:balance|total|account balance)`, String.raw`Traditional\s*\(?(?:non-?Roth)?\)?\s*balance`]); if (t) out.tspTrad = num(t[1]); }
    if (out.tspRoth == null) { const r = lab([String.raw`Roth\s+(?:balance|total|account balance)`]); if (r) out.tspRoth = num(r[1]); }
    if (out.total == null) { const t = lab([String.raw`(?:Total\s+)?account\s+balance`, String.raw`Ending\s+balance`, String.raw`Total\s+balance`]); if (t) out.total = num(t[1]); }
    if (out.tspTrad != null && out.tspRoth == null && out.total != null && out.total >= out.tspTrad) out.tspRoth = +(out.total - out.tspTrad).toFixed(2);
    if (out.tspRoth != null && out.tspTrad == null && out.total != null && out.total >= out.tspRoth) out.tspTrad = +(out.total - out.tspRoth).toFixed(2);
    if (out.tspTrad == null && out.tspRoth == null && out.total != null) { out.tspTrad = out.total; out.tspRoth = 0; out.notes.push('Only a total balance was found, so all of it is shown as Traditional. Adjust the Roth amount if you have one.'); }
    if (out.tspTrad != null && out.tspRoth != null && out.total != null && Math.abs(out.tspTrad + out.tspRoth - out.total) > 1) out.notes.push('Traditional + Roth does not equal the total found. Check the balances.');

    // 3) Investment allocation. Percent rows that add to ~100% win; otherwise derive from fund dollar balances.
    const funds = [['G', 'G Fund'], ['F', 'F Fund'], ['C', 'C Fund'], ['S', 'S Fund'], ['I', 'I Fund']];
    const lfund = /\bL\s?(Income|20[0-9]0)(?:\s+Fund)?\b/gi;
    const names = [...funds.map(f => f[1]), ...[...text.matchAll(lfund)].map(x => 'L ' + x[1].replace(/^income$/i, 'Income'))];
    const uniq = [...new Set(names)];
    const esc = s => s.replace(/ /g, String.raw`\s?`);
    const pick = (re) => { const o = {}; for (const n of uniq) { const mm = text.match(new RegExp(String.raw`\b` + esc(n) + re, 'i')); if (mm) o[n] = num(mm[1]); } return o; };
    let alloc = pick(String.raw`\b[^\n%$]{0,40}?(\d{1,3}(?:\.\d+)?)\s?%`);
    let sum = Object.values(alloc).reduce((a, b) => a + b, 0);
    if (!(sum >= 99 && sum <= 101)) {
      const dollars = pick(String.raw`\b[^\n\d$%]{0,40}` + MONEY);
      const tot = Object.values(dollars).reduce((a, b) => a + b, 0);
      alloc = {}; sum = 0;
      if (tot > 0) for (const [k, v] of Object.entries(dollars)) if (v > 0) { alloc[k] = Math.round(v / tot * 1000) / 10; sum += alloc[k]; }
    }
    alloc = Object.fromEntries(Object.entries(alloc).filter(([, v]) => v > 0));
    if (Object.keys(alloc).length && sum >= 99 && sum <= 101) out.allocation = Object.entries(alloc).map(([k, v]) => `${k} ${v}%`).join(' / ');

    // 4) Contribution elections (% of basic pay).
    const pct = w => first(text, [new RegExp(w + String.raw`[^\n%]{0,50}?(\d{1,2}(?:\.\d+)?)\s?%\s*(?:of\s+)?(?:basic\s+)?pay`, 'i'), new RegExp(w + String.raw`\s+(?:contribution\s+)?(?:election|rate)[^\n%]{0,30}?(\d{1,2}(?:\.\d+)?)\s?%`, 'i')]);
    const tp = pct('Traditional'), rp = pct('Roth');
    if (tp || rp) {
      const t = tp ? num(tp[1]) : 0, r = rp ? num(rp[1]) : 0;
      out.tspPct = +(t + r).toFixed(2); out.tspRothShare = t + r > 0 ? Math.round(r / (t + r) * 100) : 0;
    } else { const g = text.match(/(\d{1,2}(?:\.\d+)?)\s?%\s*of\s+(?:your\s+)?basic\s+pay/i); if (g) out.tspPct = num(g[1]); }

    const d = [...text.matchAll(/(?:through|ending|as of|to|-)\s*(\d{1,2}\/\d{1,2}\/\d{4}|[A-Z][a-z]+ \d{1,2}, \d{4})/g)];
    if (d.length) out.asOf = d[d.length - 1][1];
    return out;
  }

  /* PDF -> text with pdf.js (bundled, runs offline on the main thread). */
  async function pdfToText(arrayBuffer) {
    const lib = root.pdfjsLib;
    if (!lib) throw new Error('PDF reader not loaded');
    const pdf = await lib.getDocument({ data: arrayBuffer, isEvalSupported: false }).promise;
    let text = '';
    for (let i = 1; i <= pdf.numPages; i++) {
      const c = await (await pdf.getPage(i)).getTextContent();
      // rebuild lines from y positions so table rows stay on one line
      const rows = new Map();
      for (const it of c.items) { const y = Math.round(it.transform[5]); if (!rows.has(y)) rows.set(y, []); rows.get(y).push(it); }
      for (const y of [...rows.keys()].sort((a, b) => b - a)) text += rows.get(y).sort((a, b) => a.transform[4] - b.transform[4]).map(it => it.str).join(' ') + '\n';
    }
    return text;
  }

  const api = { parseTspStatement, pdfToText };
  if (typeof module !== 'undefined') module.exports = api; else root.TspImport = api;
})(this);
