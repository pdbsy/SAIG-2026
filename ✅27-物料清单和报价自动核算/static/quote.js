// 所有金额均使用整数分。除法只在行合价和整单税额两处舍入。
'use strict';
const Quote = (() => {
  function cents(value) {
    if (!/^\d+(\.\d{1,2})?$/.test(String(value))) throw new Error('请填写非负数字，最多两位小数。');
    const [whole, decimal = ''] = String(value).split('.');
    return BigInt(whole) * 100n + BigInt(decimal.padEnd(2, '0'));
  }
  function money(value, group = true) {
    const abs = value < 0n ? -value : value;
    const whole = (abs / 100n).toString();
    return (value < 0n ? '−' : '') + (group ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole)
      + '.' + String(abs % 100n).padStart(2, '0');
  }
  function upper(value) {
    const digits = '零壹贰叁肆伍陆柒捌玖', units = ['', '拾', '佰', '仟'], groups = ['', '万', '亿', '兆', '京'];
    let whole = value / 100n, numeral = '', gap = false;
    for (let i = 0; whole; whole /= 10000n, i++) {
      const chunk = Number(whole % 10000n);
      if (!chunk) { gap = true; continue; }
      let text = '', zero = false;
      for (let j = 3; j >= 0; j--) {
        const d = Math.floor(chunk / 10 ** j) % 10;
        if (d) {
          if (zero) text += '零';
          text += digits[d] + units[j];
          zero = false;
        } else if (text) zero = true;
      }
      numeral = text + groups[i] + (gap && numeral ? '零' : '') + numeral;
      gap = chunk < 1000;
    }
    const jiao = Number(value / 10n % 10n), fen = Number(value % 10n);
    return (numeral || '零') + '元' + (jiao ? digits[jiao] + '角' : fen && numeral ? '零' : '')
      + (fen ? digits[fen] + '分' : '整');
  }
  function line(item, material) {
    const area = material.unit === '㎡' ? BigInt(item.w) * BigInt(item.h) * BigInt(item.qty) : null;
    const total = area === null ? cents(item.price) * BigInt(item.qty)
      : (area * cents(item.price) + 500000n) / 1000000n;
    const size = area === null ? '—' : (String(area / 1000000n) + '.' +
      String(area % 1000000n).padStart(6, '0').replace(/0{1,4}$/, ''));
    return {total, size};
  }
  function audit(s) {
    const issues = [], prices = new Map(s.prices.map(p => [p.id, p]));
    const points = new Map(s.points.map(p => [p.id, p]));
    const matched = new Map(), lines = s.rows.map(r => line(r, prices.get(r.mat)));
    const net = lines.reduce((sum, l) => sum + l.total, 0n);
    const tax = (net * cents(s.rate) + 5000n) / 10000n;
    const gross = net + tax, words = upper(gross);
    function add(id, title, actual, expected, fix) {
      issues.push({id, title, actual, expected, fix});
    }
    const spec = p => p.w ? p.w + ' × ' + p.h + ' mm' : '按件';
    const cash = n => '¥' + money(n);
    const baseline = p => ({id:p.id, mat:p.mat, w:p.w, h:p.h, qty:p.qty, price:prices.get(p.mat).price});
    for (const row of s.rows) {
      const p = points.get(row.id);
      if (!p || matched.has(row.id)) {
        add(row.id, p ? '重复报价' : '点位未登记', prices.get(row.mat).name + ' × ' + row.qty,
          '移除此行', () => s.rows.splice(s.rows.indexOf(row), 1));
        continue;
      }
      matched.set(row.id, row);
      const m = prices.get(p.mat);
      if (row.mat !== p.mat) {
        add(p.id, '物料不符', prices.get(row.mat).name, m.name + '（同步规格、单价）',
          () => Object.assign(row, baseline(p), {qty:row.qty}));
      } else {
        if (row.w !== p.w || row.h !== p.h)
          add(p.id, '尺寸不符', spec(row), spec(p), () => Object.assign(row, {w:p.w, h:p.h}));
        if (cents(row.price) !== cents(m.price))
          add(p.id, '单价不符', cash(cents(row.price)), cash(cents(m.price)), () => row.price = m.price);
      }
      if (row.qty !== p.qty) add(p.id, '数量不符', row.qty, p.qty, () => row.qty = p.qty);
    }
    // Compare each point once, including duplicates, omitted and unregistered items.
    const differences = new Map();
    s.rows.forEach((r,i)=>differences.set(r.id,(differences.get(r.id) || 0n) + lines[i].total));
    let target = 0n;
    for (const p of s.points) {
      const m = prices.get(p.mat), r = baseline(p);
      const cost = line(r, m).total;
      target += cost;
      differences.set(p.id,(differences.get(p.id) || 0n) - cost);
      if (!matched.has(p.id)) add(p.id, '点位漏报', '未报价', m.name + ' × ' + p.qty, () => {
        const position = s.rows.findIndex(other => s.points.findIndex(point => point.id === other.id) > s.points.indexOf(p));
        s.rows.splice(position < 0 ? s.rows.length : position, 0, r);
      });
    }
    const taxDifference = tax - (target * cents(s.benchmark) + 5000n) / 10000n;
    target += (target * cents(s.benchmark) + 5000n) / 10000n;
    if (cents(s.rate) !== cents(s.benchmark))
      add('整单', '税点不符', s.rate + '%', s.benchmark + '%', () => s.rate = s.benchmark);
    if (s.taxDeclared && cents(s.taxDeclared) !== tax)
      add('整单', '税额不符', cash(cents(s.taxDeclared)), cash(tax), () => s.taxDeclared = '');
    if (s.declared && cents(s.declared) !== gross)
      add('整单', '合计不符', cash(cents(s.declared)), cash(gross), () => s.declared = '');
    if (s.written && s.written.replace(/\s/g, '').replace(/^人民币/, '').replace(/圆/g, '元').replace(/正$/, '整').replace(/角$/, '角整') !== words)
      add('整单', '大写不符', s.written, words, () => s.written = '');
    return {issues, net, tax, gross, words, lines, matched, target, prices, points, differences, taxDifference};
  }
  function repair(s) {
    for (const issue of audit(s).issues) issue.fix();
    // 修正明细后，重新核对先前与错误合计相符的手填金额。
    for (const issue of audit(s).issues) issue.fix();
  }
  return {cents, money, upper, line, audit, repair};
})();
if (typeof module !== 'undefined') module.exports = Quote;
