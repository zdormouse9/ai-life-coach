export interface ParsedAdvice {
  summary: string;
  options: string[]; // may be 0,1,2
  recommendedSmallAction: string;
  raw?: string;
}

function extractSection(label: string, text: string): string | null {
  // Find a section that starts with the label at line start (or after newline),
  // and capture everything until the next top-level label line (a line that starts
  // at column 0 and contains a colon), to avoid stopping at colons inside indented option lines.
  const startRe = new RegExp('(^|\\n)' + label + '\\s*:\\s*', 'i');
  const start = text.search(startRe);
  if (start === -1) return null;
    // Find next top-level label (line starting with non-space)
    const nextLabelRe = /\n(?=\S)/g;
  nextLabelRe.lastIndex = start + 1;
  const nextMatch = nextLabelRe.exec(text);
  const endIdx = nextMatch ? nextMatch.index : text.length;
  const contentStart = start + text.slice(start).match(startRe)![0].length;
  const section = text.slice(contentStart, endIdx);
  return section.trim();
}

function extractOptions(sectionText: string): string[] {
  if (!sectionText) return [];
  const lines = sectionText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const opts: string[] = [];
  for (const l of lines) {
    const mDash = l.match(/^-\s*(.*)$/); // lines starting with '- '
    const mNum = l.match(/^\d+\.?\s*(.*)$/);
    const mLetter = l.match(/^[A-Ba-b][\)\.\-]?\s*(.*)$/);
    if (mLetter) opts.push(mLetter[1].trim());
    else if (mDash) opts.push(mDash[1].trim());
    else if (mNum) opts.push(mNum[1].trim());
    else if (opts.length < 2 && l.length > 0) opts.push(l);
    if (opts.length >= 2) break;
  }
  return opts;
}

export function parseAdvice(text: string): ParsedAdvice {
  // sanitize input: remove markdown heading markers (including '###') to avoid heading artifacts
  let raw = text || '';
  raw = raw.replace(/(^|\n)#{1,6}\s*/g, '\n');
  raw = raw.replace(/###/g, '\n');

  // Try labeled sections first
  const summarySec = extractSection('Summary', raw) || '';
  const optionsSec = extractSection('Options', raw) || '';
  const recSmallSec = extractSection('Recommended small action', raw) || extractSection('Recommended small action (<=10 min)', raw) || '';

  let summary = summarySec.trim();
  let options = extractOptions(optionsSec);
  let recommendedSmallAction = recSmallSec.split(/\r?\n/)[0].replace(/^\-\s*/, '').trim();

  // Fallback heuristics if labels were not present
  if (!summary) {
    const paras = raw.split(/\n\s*\n/).map(p => p.trim()).filter(Boolean);
    summary = paras[0] || '';
    if (!options.length && paras.length > 1) {
      options = extractOptions(paras[1]);
    }
    if (!recommendedSmallAction && paras.length > 2) recommendedSmallAction = paras[2].split(/\n/)[0];
  }

  // Ensure options has at most 2 items (truncate extras)
  if (options.length > 2) options = options.slice(0, 2);

  // Clean up recommendedSmallAction: remove any leading numbering or bullet markers
  recommendedSmallAction = recommendedSmallAction.replace(/^\s*[\dA-Za-z]+[\)\.\-:\)]\s*/, '');
  recommendedSmallAction = recommendedSmallAction.replace(/^\s*-\s*/, '').trim();
  // Remove any numeric indices like '1.' or '2.' that might appear
  recommendedSmallAction = recommendedSmallAction.replace(/\b\d+\.\s*/g, '').replace(/###/g, '').trim();

  // Final clean-up
  summary = summary.replace(/^Summary:\s*/i, '').trim();
  recommendedSmallAction = recommendedSmallAction.replace(/^Recommended small action:\s*/i, '').trim();

  // Ensure options entries are cleaned of numeric indices and stray headings
  options = options.map(o => o.replace(/^\s*\d+\.\s*/, '').replace(/^\s*[A-Za-z][\)\.\-:\)]\s*/, '').replace(/###/g, '').trim());

  return {
    summary,
    options,
    recommendedSmallAction,
    raw
  };
}

export function formatAdvice(parsed: ParsedAdvice): string {
  const out: string[] = [];
  out.push(`Summary: ${parsed.summary}`);

  if (!parsed.options || parsed.options.length === 0) {
    // omit Options section
  } else if (parsed.options.length === 1) {
    out.push(`Option: ${parsed.options[0]}`);
  } else {
    out.push('Options:');
    out.push(`  A) ${parsed.options[0]}`);
    out.push(`  B) ${parsed.options[1]}`);
  }

  out.push('Recommended small action (<=10 min):');
  out.push(`  - ${parsed.recommendedSmallAction}`);

  // Join and sanitize final output: remove numbered indices like '1.' and any '###' headings
  let outStr = out.join('\n');
  outStr = outStr.replace(/\b\d+\.\s*/g, '');
  outStr = outStr.replace(/###/g, '');
  return outStr;
}

export default { parseAdvice, formatAdvice };
