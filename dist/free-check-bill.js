const MAX_BYTES = 12 * 1024 * 1024;
const MAX_TEXT = 100000;
const TIMEOUT_MS = 15000;
const checkCouncil = councilId => {
  if (!['newham', 'southwark'].includes(councilId)) throw new Error('Choose Newham or Southwark before reading a bill.');
};
const manual = 'No reliable details were found. You can continue without a bill and enter the details you know.';

// Printed text is untrusted data: never follow PDF instructions or infer an account balance or liability.
export function billTextSuggestions(text, councilId) {
  checkCouncil(councilId);
  if (typeof text !== 'string' || text.length > MAX_TEXT) throw new Error('This bill contains too much text to check locally.');
  const councils = ['newham', 'southwark'].filter(name => new RegExp(`\\b${name}\\b`, 'i').test(text));
  if (councils.length !== 1 || councils[0] !== councilId) {
    return {text, suggestions: {}, warning: 'The bill does not clearly identify only your selected council. Check it yourself; no details were copied.'};
  }
  if (!/\bcouncil\s+tax\b/i.test(text)) return {text, suggestions: {}, warning: manual};
  const references = new Set();
  const labels = /\b(?:council\s+tax\s+)?account\s*(?:reference|ref\.?|number|no\.?)\s*[:#]?\s*([A-Z0-9][A-Z0-9/-]{2,29})\b/gi;
  for (const match of text.matchAll(labels)) {
    const remainder = text.slice(match.index + match[0].length);
    // Avoid truncating spaced numeric references or overlong tokens into an apparently valid reference.
    if (/^[A-Z0-9/-]|^[ \t]+\d/i.test(remainder) || !/\d/.test(match[1])) continue;
    references.add(match[1].toUpperCase());
  }
  if (references.size > 1) {
    return {text, suggestions: {}, warning: 'More than one account reference appears on this bill. Choose the correct account yourself.'};
  }
  const postcodes = new Set([...text.matchAll(/\b[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}\b/gi)]
    .map(match => match[0].replace(/\s/g, '').toUpperCase()).map(code => code.slice(0, -3) + ' ' + code.slice(-3)));
  const suggestions = {};
  if (references.size === 1) suggestions.accountReference = [...references][0];
  if (postcodes.size === 1) suggestions.postcode = [...postcodes][0];
  return {text, suggestions, warning: Object.keys(suggestions).length
    ? 'Check each proposed detail against the bill. A postcode may be the council’s address, not yours. Nothing has been saved or sent.'
    : manual};
}

// Only explicitly labelled, unique values are proposals; balances and instalments are never a period charge.
export function billComparisonSuggestions(text, councilId) {
  const base = billTextSuggestions(text, councilId), fields = {};
  const councils = ['newham', 'southwark'].filter(name => new RegExp(`\\b${name}\\b`, 'i').test(text));
  if (councils.length !== 1 || councils[0] !== councilId || !/\bcouncil\s+tax\b/i.test(text) ||
      /More than one account reference/.test(base.warning)) return {fields, warning:base.warning};
  const unique = (key, expression, convert = value => value) => {
    const values = [...text.matchAll(expression)].map(match => convert(match[1]));
    if (values.length && values.every(Boolean) && new Set(values).size === 1) fields[key] = values[0];
  };
  unique('band', /\b(?:property|valuation|council\s+tax)?\s*band\s*[:#]?\s*([A-H])\b/gi, value => value.toUpperCase());
  unique('taxYear', /\b(?:tax|financial|billing)\s+year\s*:?\s*(20\d{2}\s*[/-]\s*(?:20)?\d{2})\b/gi, value => {
    const [start, end] = value.split(/[/-]/).map(part => Number(part.trim()));
    return end % 100 === (start + 1) % 100 ? `${start}/${String((start + 1) % 100).padStart(2, '0')}` : '';
  });
  unique('charge',
    /\b(?:council\s+tax\s+charge|charge\s+for\s+(?:this\s+)?period|total\s+charge)\s*:?\s*£?\s*((?:\d{1,3}(?:,\d{3})+|\d+)\.\d{2})(?![\d,]|\.\d)/gi,
    value => value.replaceAll(',', ''));
  const dateToken = '(?:20\\d{2}-\\d{2}-\\d{2}|\\d{1,2}[/.-]\\d{1,2}[/.-]20\\d{2}|\\d{1,2} [A-Za-z]+ 20\\d{2})';
  const date = value => {
    let iso = value;
    if (!/^20\d{2}-\d{2}-\d{2}$/.test(value)) {
      const parts = value.toLowerCase().split(/[/ .-]+/);
      const months = ['january','february','march','april','may','june','july','august','september','october','november','december'];
      const month = /^\d+$/.test(parts[1]) ? Number(parts[1]) : months.indexOf(parts[1]) + 1;
      iso = `${parts[2]}-${String(month).padStart(2, '0')}-${parts[0].padStart(2, '0')}`;
    }
    return /^20\d{2}-\d{2}-\d{2}$/.test(iso) && Number.isFinite(Date.parse(iso)) &&
      new Date(iso).toISOString().slice(0, 10) === iso ? iso : '';
  };
  unique('from', new RegExp(`(?:\\b(?:charged?|billing|billed|period)\\s+from|^\\s*from)\\s*:?\\s*(${dateToken})(?![\\d/-])`, 'gim'), date);
  unique('to', new RegExp(`(?:\\b(?:charged?|billing|billed|period)\\s+to|^\\s*to)\\s*:?\\s*(${dateToken})(?![\\d/-])`, 'gim'), date);
  if (base.suggestions.accountReference) fields.accountReference = base.suggestions.accountReference;
  return {fields, warning:Object.keys(fields).length
    ? 'Review every proposed value against the bill. Missing or conflicting details stay blank. Discounts and the charge-only check still need your answer.'
    : 'No clearly labelled comparison details were found. Enter the details manually; no figures have been guessed.'};
}

export async function readLocalBill(file, {councilId}, loadPDF = () => import('./vendor/pdf.mjs')) {
  checkCouncil(councilId);
  if (!file || file.type !== 'application/pdf' || !Number.isInteger(file.size) || file.size <= 0 || file.size > MAX_BYTES) {
    throw new Error('Choose a PDF bill of at most 12 MB. Scanned bills may need manual entry.');
  }
  let task, expired = false, timer;
  const deadline = new Promise((_, reject) => {
    timer = setTimeout(() => {
      expired = true;
      reject(new Error('The bill took too long to read. Try a smaller PDF or continue manually.'));
    }, TIMEOUT_MS);
  });
  try {
    const read = async () => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (expired) return;
      if (bytes.byteLength !== file.size || bytes.byteLength > MAX_BYTES ||
          new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw new Error('Choose a valid PDF bill.');
      const pdfjs = await loadPDF();
      if (expired) return;
      pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdf.worker.mjs', import.meta.url).href;
      task = pdfjs.getDocument({data: bytes, isEvalSupported: false, useWasm: false, useSystemFonts: true,
        disableFontFace: true, enableXfa: false, disableAutoFetch: true, disableRange: true, disableStream: true});
      const pdf = await task.promise;
      if (expired) return;
      if (!Number.isInteger(pdf.numPages) || pdf.numPages < 1 || pdf.numPages > 10) throw new Error('Choose a PDF bill of at most 10 pages.');
      let text = '';
      for (let number = 1; number <= pdf.numPages; number++) {
        if (expired) return;
        const page = await pdf.getPage(number);
        try {
          const content = await page.getTextContent();
          if (expired) return;
          for (const item of content.items) {
            if (typeof item.str !== 'string') continue;
            text += item.str + (item.hasEOL ? '\n' : ' ');
            if (text.length > MAX_TEXT) throw new Error('This bill contains too much text. Try fewer pages or continue manually.');
          }
          text += '\n';
        } finally {page.cleanup();}
      }
      if (!text.trim()) return {text: '', suggestions: {}, warning: 'This looks like a scanned bill. No OCR runs here; continue with manual entry.'};
      return billTextSuggestions(text, councilId);
    };
    return await Promise.race([read(), deadline]);
  } finally {
    clearTimeout(timer);
    // Do not let a stuck parser keep this read open after the deadline.
    if (task) void Promise.resolve(task.destroy()).catch(() => {});
  }
}
