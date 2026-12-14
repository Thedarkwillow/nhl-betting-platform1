(function () {
  'use strict';

  const storageKey = 'prop-nexus-payout-quotes-v1';
  const formats = ['Power', 'Flex'];
  const platforms = ['PrizePicks', 'Underdog'];
  const money = cents => new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'}).format(cents / 100);

  function decimalUnits(value, precision, label) {
    const input = String(value).trim();
    if (!new RegExp('^\\d{1,6}(?:\\.\\d{1,' + precision + '})?$').test(input)) {
      throw new Error('Enter a valid ' + label + ' with up to ' + precision + ' decimal places.');
    }
    const [whole, fraction = ''] = input.split('.');
    return Number(whole + fraction.padEnd(precision, '0'));
  }

  function checkQuote(values) {
    const {platform, format, date} = values;
    if (!platforms.includes(platform) || !formats.includes(format)) throw new Error('Choose a platform and entry format.');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error('Enter the slate date.');
    const legs = values.legs.split('\n').map(line => line.trim().replace(/\s+/g, ' ')).filter(Boolean);
    if (legs.length < 2 || legs.length > 8 || new Set(legs.map(leg => leg.toLowerCase())).size !== legs.length) {
      throw new Error('Enter 2–8 distinct picks, one per line.');
    }
    const stake = decimalUnits(values.stake, 2, 'entry fee');
    if (stake === 0) throw new Error('Enter a positive entry fee.');

    const outcomes = values.outcomes.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
      const parts = line.split(/[\s,]+/);
      if (parts.length !== 3 || !/^\d$/.test(parts[0]) || Number(parts[0]) > legs.length) {
        throw new Error('Use one line per outcome: correct picks, multiplier, displayed amount or dash.');
      }
      const [hits, multiplier, shown] = parts;
      if (format === 'Power' && Number(hits) !== legs.length && Number(multiplier) !== 0) {
        throw new Error('Use a lineup with only an all-correct payout for this Power quote.');
      }
      const multiplierUnits = decimalUnits(multiplier, 4, 'payout multiplier');
      if (multiplierUnits > 100000000) throw new Error('The multiplier exceeds the supported range.');
      const gross = Number((BigInt(stake) * BigInt(multiplierUnits) + 5000n) / 10000n);
      const displayed = shown === '-' ? null : decimalUnits(shown.replace(/^\$/, ''), 2, 'displayed gross return');
      if (displayed !== null && gross !== displayed) {
        throw new Error(hits + ' correct: the multiplier calculates ' + money(gross) + ', but the preview amount entered is ' + money(displayed) + '.');
      }
      return {hits: Number(hits), multiplier: multiplierUnits / 10000, gross, net: gross - stake, displayed};
    }).sort((a, b) => b.hits - a.hits);
    if (!outcomes.length || outcomes[0].hits !== legs.length || outcomes[0].displayed === null ||
        new Set(outcomes.map(row => row.hits)).size !== outcomes.length) {
      throw new Error('Enter the all-correct outcome with its displayed amount, and use each hit count only once.');
    }
    return {platform, format, date, legs, stake, outcomes};
  }

  function quoteKey(quote) {
    return JSON.stringify([quote.platform, quote.format, quote.date, quote.stake,
      quote.legs.map(leg => leg.toLowerCase()).sort(), quote.outcomes.map(({hits, multiplier}) => [hits, multiplier])]);
  }

  if (typeof module === 'object' && module.exports) module.exports = {checkQuote, quoteKey};
  if (typeof document === 'undefined') return;

  const form = document.querySelector('#payout-quote-check');
  if (!form) return;
  const result = form.querySelector('[data-quote-result]');
  const rows = form.querySelector('[data-quote-rows]');
  const table = rows.closest('table');
  const history = document.querySelector('#payout-quote-history');
  const screenshot = form.elements.screenshot;
  const preview = form.querySelector('[data-quote-preview]');
  let screenshotUrl;
  function savedQuotes() {
    return JSON.parse(localStorage.getItem(storageKey) || '[]');
  }

  function renderHistory() {
    history.replaceChildren();
    for (const quote of savedQuotes().slice().reverse()) {
      const item = document.createElement('li');
      const details = document.createElement('details');
      const title = document.createElement('summary');
      title.textContent = [quote.date, quote.platform, quote.format, quote.legs.length + ' picks', money(quote.stake)].join(' · ');
      details.append(title);
      const content = document.createElement('p');
      content.textContent = quote.legs.join(' | ');
      const payouts = document.createElement('p');
      payouts.textContent = quote.outcomes.map(row => row.hits + ' correct: ' + row.multiplier + '×, ' + money(row.gross) + ' gross, ' + money(row.net) + ' net').join(' | ');
      details.append(content, payouts);
      item.append(details);
      history.append(item);
    }
  }

  screenshot.addEventListener('change', () => {
    if (screenshotUrl) URL.revokeObjectURL(screenshotUrl);
    const file = screenshot.files[0];
    preview.hidden = !file;
    if (!file) {
      preview.removeAttribute('src');
      screenshotUrl = undefined;
      return;
    }
    screenshotUrl = URL.createObjectURL(file);
    preview.src = screenshotUrl;
  });

  form.addEventListener('input', () => {
    rows.replaceChildren();
    table.hidden = true;
    result.textContent = '';
    form.elements.confirmed.checked = false;
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    rows.replaceChildren();
    table.hidden = true;
    try {
      const quote = checkQuote(Object.fromEntries(new FormData(form)));
      if (event.submitter?.value === 'save') {
        if (!form.elements.confirmed.checked) throw new Error('Confirm that the exact picks and outcomes match the app preview before saving.');
        const saved = savedQuotes();
        if (saved.some(existing => quoteKey(existing) === quoteKey(quote))) {
          result.textContent = 'This exact quote is already saved on this device.';
        } else {
          localStorage.setItem(storageKey, JSON.stringify([...saved, quote]));
          renderHistory();
          result.textContent = 'Quote saved on this device.';
        }
      } else {
        result.textContent = 'Entered amounts match the payout math. Check the picks against your screenshot before saving.';
      }
      for (const {hits, multiplier, gross, net, displayed} of quote.outcomes) {
        const row = rows.insertRow();
        for (const value of [hits, multiplier + '×', money(gross), money(net), displayed === null ? 'Calculated only' : 'Amount matched']) {
          row.insertCell().textContent = value;
        }
      }
      table.hidden = false;
    } catch (error) {
      result.textContent = 'Needs review: ' + error.message;
    }
  });

  form.elements.confirmed.addEventListener('input', event => event.stopPropagation());

  try {
    renderHistory();
  } catch {
    result.textContent = 'Saved quotes are unavailable on this device.';
  }
}());
