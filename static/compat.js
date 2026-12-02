'use strict';
// Older browsers (Windows 7 has Chrome / Edge 109 at most) don't know CSS color-mix(),
// so they drop every rule that uses it — e.g. a selected file in Files wasn't shown as
// selected. There, this works the colours out once from the style sheet (with this
// theme's colours) and adds them as plain colours; again when the theme changes.
// Newer browsers do nothing here.

const ColorMixFix = {
  needed() { return !(window.CSS && CSS.supports && CSS.supports('color', 'color-mix(in srgb, red 50%, blue)')); },
  // a colour (any CSS form) → [r, g, b, a] (0-255, 0-1), as the browser reads it
  rgba(c) {
    const el = this.probe ||= Object.assign(document.createElement('i'), { hidden: true });
    if (!el.isConnected) document.body.append(el);
    el.style.color = ''; el.style.color = c;
    const m = getComputedStyle(el).color.match(/[\d.]+/g) || [0, 0, 0, 0];
    return [+m[0], +m[1], +m[2], m[3] === undefined ? 1 : +m[3]];
  },
  // color-mix(in srgb, A p%, B q%) as CSS does it (premultiplied alpha)
  mix(args, resolve) {
    const parts = []; let depth = 0, cur = '';
    for (const ch of args) { if (ch === '(') depth++; if (ch === ')') depth--; if (ch === ',' && !depth) { parts.push(cur.trim()); cur = ''; } else cur += ch; }
    parts.push(cur.trim());
    if (parts.length !== 3) return null;
    const side = s => { const m = s.match(/^(.*?)\s+([\d.]+)%$/); return m ? [m[1], +m[2] / 100] : [s, null]; };
    let [a, pa] = side(parts[1]), [b, pb] = side(parts[2]);
    if (pa === null && pb === null) pa = pb = 0.5; else if (pa === null) pa = 1 - pb; else if (pb === null) pb = 1 - pa;
    const sum = pa + pb || 1; pa /= sum; pb /= sum;
    const A = this.rgba(resolve(a)), B = this.rgba(resolve(b)), al = A[3] * pa + B[3] * pb;
    const ch = i => al ? Math.round((A[i] * A[3] * pa + B[i] * B[3] * pb) / al) : 0;
    return `rgba(${ch(0)}, ${ch(1)}, ${ch(2)}, ${+al.toFixed(3)})`;
  },
  // every color-mix(...) in a value, innermost first
  value(v, resolve) {
    for (let n = 0; n < 20 && v.includes('color-mix('); n++) {
      const i = v.lastIndexOf('color-mix('); let d = 0, j = i + 9;
      for (; j < v.length; j++) { if (v[j] === '(') d++; if (v[j] === ')' && --d === 0) break; }
      const out = this.mix(v.slice(i + 10, j), resolve);
      if (!out) return null;
      v = v.slice(0, i) + out + v.slice(j + 1);
    }
    return v;
  },
  // the rules with color-mix() from the style sheet's text, as plain colours (dark ones scoped like Theme does)
  build(css, resolve) {
    const t = css.replace(/\/\*[\s\S]*?\*\//g, ''), stack = [], out = [];
    let start = 0;
    for (let i = 0; i < t.length; i++) {
      if (t[i] === '{') { stack.push({ pre: t.slice(start, i).trim(), at: i + 1 }); start = i + 1; }
      else if (t[i] === '}') {
        const top = stack.pop(); start = i + 1;
        if (!top || top.pre.startsWith('@')) continue;
        const body = t.slice(top.at, i); if (!body.includes('color-mix(')) continue;
        const decls = body.split(';').filter(d => d.includes('color-mix(')).map(d => { const k = d.indexOf(':'); const v = this.value(d.slice(k + 1).trim(), resolve); return v ? `${d.slice(0, k).trim()}: ${v}` : ''; }).filter(Boolean);
        if (!decls.length) continue;
        const media = stack.map(s => s.pre).filter(p => p.startsWith('@media'));
        const dark = media.some(m => /prefers-color-scheme:\s*dark/.test(m)), other = media.filter(m => !/prefers-color-scheme/.test(m));
        let sel = top.pre;
        if (dark) sel = sel.split(',').map(x => x.trim() === ':root' ? ':root[data-theme="dark"]' : `:root[data-theme="dark"] ${x.trim()}`).join(', ');
        const rule = `${sel} { ${decls.join('; ')} }`;
        out.push(other.length ? other.reduce((r, m) => `${m} { ${r} }`, rule) : rule);
      }
    }
    return out.join('\n');
  },
  async run(force) {
    if (!force && !this.needed()) return;
    try { this.css ||= await (await fetch('style.css')).text(); } catch { return; }
    const root = getComputedStyle(document.documentElement);
    const resolve = v => { for (let n = 0; n < 5 && v.includes('var('); n++) v = v.replace(/var\((--[\w-]+)(?:,\s*([^()]*))?\)/g, (m, name, def) => root.getPropertyValue(name).trim() || def || 'transparent'); return v; };
    let st = document.getElementById('colorMixFix');
    if (!st) { st = Object.assign(document.createElement('style'), { id: 'colorMixFix' }); document.head.append(st); }
    st.textContent = this.build(this.css, resolve);
  },
};
if (ColorMixFix.needed()) {
  const go = () => ColorMixFix.run();
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
  new MutationObserver(go).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] }); // the theme's colours
}
