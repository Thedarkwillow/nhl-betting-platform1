(function () {
  'use strict';

  const storageKey = 'prop-nexus-payout-quotes-v1';
  const formats = ['Power', 'Flex'];
  const platforms = ['PrizePicks', 'Underdog'];
  const money = cents => new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'}).format(cents / 100);
  const percent = probability => (probability * 100).toFixed(2) + '%';
  // Published Underdog Fantasy Pick'em base rates, listed from all correct down.
  // https://help.underdogsports.com/en/articles/13780101-pick-em-standard-flex-entry-payouts
  const underdog = {
    Power: {2: [3.5], 3: [6.5], 4: [12], 5: [20], 6: [35], 7: [65], 8: [120]},
    Flex: {3: [3.25, 1.09], 4: [6, 1.4], 5: [10, 2.5], 6: [25, 2.6, 0.25], 7: [40, 2.75, 0.5], 8: [80, 3, 1]}
  };

  function decimalUnits(value, precision, label) {
    const input = String(value).trim();
    if (!new RegExp('^\\d{1,6}(?:\\.\\d{1,' + precision + '})?$').test(input)) {
      throw new Error('Enter a valid ' + label + ' with up to ' + precision + ' decimal places.');
    }
    const [whole, fraction = ''] = input.split('.');
    return Number(whole + fraction.padEnd(precision, '0'));
  }

  function breakEven(payouts) {
    const count = payouts.length - 1;
    let lower = 0;
    let upper = 1;
    for (let iteration = 0; iteration < 45; iteration++) {
      const p = (lower + upper) / 2;
      let expected = 0;
      let combinations = 1;
      for (let hits = 0; hits <= count; hits++) {
        expected += combinations * p ** hits * (1 - p) ** (count - hits) * payouts[hits];
        combinations *= (count - hits) / (hits + 1);
      }
      if (expected < 1) lower = p;
      else upper = p;
    }
    return upper;
  }

  function standardReference(values, engine) {
    const {platform, format} = values;
    const count = Number(values.count);
    if (!platforms.includes(platform) || !formats.includes(format) || !Number.isInteger(count) || count < 2 || count > 8) return null;
    const stake = decimalUnits(values.stake, 2, 'entry fee');
    if (stake === 0) throw new Error('Enter a positive entry fee.');
    const udRates = underdog[format][count];
    const payouts = Array.from({length: count + 1}, (_, hits) => platform === 'Underdog'
      ? udRates && (udRates[count - hits] ?? 0)
      : engine.multiplier(platform, format.toLowerCase(), count, hits, [])?.value);
    if (!payouts[count]) return null;
    const outcomes = payouts.map((multiplier, hits) => {
      const gross = Math.round(stake * Math.round(multiplier * 100) / 100);
      return {hits, multiplier, gross, net: gross - stake};
    }).filter(outcome => outcome.multiplier > 0).reverse();
    return {outcomes, breakEven: breakEven(payouts)};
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

  function onePickComparison(previous, current) {
    if (previous.platform !== current.platform || previous.format !== current.format ||
        previous.date !== current.date || previous.stake !== current.stake || previous.legs.length !== current.legs.length) return null;
    const oldKeys = new Set(previous.legs.map(leg => leg.toLowerCase()));
    const newKeys = new Set(current.legs.map(leg => leg.toLowerCase()));
    const oldLegs = previous.legs.filter(leg => !newKeys.has(leg.toLowerCase()));
    const newLegs = current.legs.filter(leg => !oldKeys.has(leg.toLowerCase()));
    if (oldLegs.length !== 1 || newLegs.length !== 1) return null;
    const oldPayouts = new Map(previous.outcomes.map(outcome => [outcome.hits, outcome.multiplier]));
    const matched = current.outcomes.filter(outcome => oldPayouts.has(outcome.hits));
    const outcomes = matched.map(({hits, multiplier}) => ({hits, before: oldPayouts.get(hits), after: multiplier}));
    return {oldLeg: oldLegs[0], newLeg: newLegs[0], outcomes};
  }

  if (typeof module === 'object' && module.exports) module.exports = {checkQuote, quoteKey, standardReference, onePickComparison};
  if (typeof document === 'undefined') return;

  const reference = document.querySelector('#payout-reference');
  if (reference) {
    const output = reference.querySelector('output');
    const renderReference = () => {
      try {
        const calculation = standardReference(Object.fromEntries(new FormData(reference)), window.ResearchLineupEngine);
        if (!calculation) {
          output.textContent = 'No published base rate for these selections.';
          return;
        }
        const lines = calculation.outcomes.map(({hits, multiplier, gross, net}) =>
          hits + ' correct: ' + multiplier + '×, ' + money(gross) + ' gross, ' + money(net) + ' net');
        output.textContent = lines.join(' · ') + ' · Break-even per pick: ' + percent(calculation.breakEven);
      } catch (error) {
        output.textContent = error.message;
      }
    };
    reference.addEventListener('submit', event => event.preventDefault());
    reference.addEventListener('input', renderReference);
    renderReference();
  }

  const form = document.querySelector('#payout-quote-check');
  if (!form) return;
  const result = form.querySelector('[data-quote-result]');
  const rows = form.querySelector('[data-quote-rows]');
  const table = rows.closest('table');
  const history = document.querySelector('#payout-quote-history');
  const screenshot = form.elements.screenshot;
  const preview = form.querySelector('[data-quote-preview]');
  const quoteBreakEven = form.querySelector('[data-quote-break-even]');
  const comparisons = form.querySelector('[data-quote-comparisons]');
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

  function renderComparisons(quote) {
    let saved;
    try {
      saved = savedQuotes();
    } catch {
      return;
    }
    const pairs = saved.slice().reverse().map(previous => onePickComparison(previous, quote)).filter(Boolean);
    for (const {oldLeg, newLeg, outcomes} of pairs.slice(0, 5)) {
      const item = document.createElement('li');
      const changes = outcomes.map(({hits, before, after}) => hits + ' correct: ' + before + '× → ' + after + '×');
      item.textContent = 'Compared with saved quote: ' + oldLeg + ' → ' + newLeg + '. ' + changes.join(' · ');
      comparisons.append(item);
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
    quoteBreakEven.textContent = '';
    comparisons.replaceChildren();
    form.elements.confirmed.checked = false;
  });

  form.addEventListener('submit', event => {
    event.preventDefault();
    rows.replaceChildren();
    table.hidden = true;
    quoteBreakEven.textContent = '';
    comparisons.replaceChildren();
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
      const allHit = quote.outcomes[0].multiplier;
      if (quote.format === 'Power' && allHit >= 1) {
        quoteBreakEven.textContent = 'All-hit break-even: ' + percent(1 / allHit) + ' if all other outcomes return zero.';
      }
      renderComparisons(quote);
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
