#!/usr/bin/env node
/**
 * Large-text layout check:  npm run check:large-text
 *
 * Fails if a screen has a layout that breaks when the phone's text size is
 * increased (Settings → Accessibility → Larger Text). Text grows up to 1.3x
 * (app-wide cap in patches/react-native+0.81.5.patch).
 *
 *   ROW-OVERFLOW      Text in a row next to other elements that can't shrink or
 *                     wrap → pushed off-screen / off the card.
 *                     Fix: flexShrink: 1 on the text (or numberOfLines + adjustsFontSizeToFit).
 *   FIXED-HEIGHT      Text inside a box with a fixed height → clipped.
 *   FIXED-WIDTH-TEXT  Text/TextInput with a fixed width → clipped.
 *                     Fix for glyphs/numbers in fixed shapes: maxFontSizeMultiplier={1}.
 *
 * Add a `large-text-ok` comment on the element's line (or the line above) to
 * accept a finding that is fine (e.g. a large fixed container).
 */
const fs = require('fs'), path = require('path');
const R = path.resolve(__dirname, '..') + '/';
const parser = require(R + 'node_modules/@babel/parser');
const traverse = require(R + 'node_modules/@babel/traverse').default;
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => {
  const p = path.join(d, e.name);
  if (e.isDirectory()) return ['data', 'utils'].includes(e.name) && d.endsWith('src') && e.name === 'data' ? [] : walk(p);
  return p.endsWith('.js') ? [p] : [];
});
const files = process.argv.slice(2).length ? process.argv.slice(2) : [...walk(path.join(R, 'src')), path.join(R, 'App.js')];
const TEXTY = new Set(['Text', 'TextInput']);
const report = [];
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  let ast; try { ast = parser.parse(src, { sourceType: 'module', plugins: ['jsx'] }); } catch (e) { report.push(`${file}: PARSE ERROR ${e.message}`); continue; }
  // collect StyleSheet.create entries: name -> {prop: rawSource}
  const styles = {};
  traverse(ast, { CallExpression(p) {
    const c = p.node.callee; if (!(c.type === 'MemberExpression' && c.object.name === 'StyleSheet' && c.property.name === 'create')) return;
    const obj = p.node.arguments[0]; if (!obj || obj.type !== 'ObjectExpression') return;
    for (const prop of obj.properties) { if (prop.type !== 'ObjectProperty' || prop.value.type !== 'ObjectExpression') continue;
      const name = prop.key.name || prop.key.value; styles[name] = {};
      for (const sp of prop.value.properties) if (sp.type === 'ObjectProperty') styles[name][sp.key.name || sp.key.value] = src.slice(sp.value.start, sp.value.end); }
  } });
  const styleOf = (el) => { // merge styles referenced in style={...}
    const attr = el.openingElement.attributes.find((a) => a.type === 'JSXAttribute' && a.name.name === 'style'); const out = {};
    if (!attr || !attr.value || attr.value.type !== 'JSXExpressionContainer') return out;
    const visit = (n) => { if (!n) return;
      if (n.type === 'MemberExpression' && n.object.name === 'styles') Object.assign(out, styles[n.property.name] || {});
      else if (n.type === 'ArrayExpression') n.elements.forEach(visit);
      else if (n.type === 'LogicalExpression') { visit(n.left); visit(n.right); }
      else if (n.type === 'ConditionalExpression') { visit(n.consequent); visit(n.alternate); }
      else if (n.type === 'ObjectExpression') n.properties.forEach((pp) => { if (pp.type === 'ObjectProperty') out[pp.key.name || pp.key.value] = src.slice(pp.value.start, pp.value.end); }); };
    visit(attr.value.expression); return out; };
  const nameOf = (el) => { const n = el.openingElement.name; return n.type === 'JSXIdentifier' ? n.name : n.type === 'JSXMemberExpression' ? `${n.object.name}.${n.property.name}` : '?'; };
  const hasAttr = (el, a) => el.openingElement.attributes.some((x) => x.type === 'JSXAttribute' && x.name.name === a);
  const jsxKids = (el) => el.children.filter((c) => c.type === 'JSXElement');
  const line = (n) => src.slice(0, n.start).split('\n').length;
  const srcLines = src.split('\n');
  const okAt = (n) => { const l = line(n); return /large-text-ok/.test(srcLines[l - 1] || '') || /large-text-ok/.test(srcLines[l - 2] || ''); };
  const isNum = (v) => v !== undefined && !/%|'auto'|"auto"/.test(v);
  const textOnlyKids = (el) => jsxKids(el).filter((k) => TEXTY.has(nameOf(k).replace('Animated.', '')));
  traverse(ast, { JSXElement(p) {
    const el = p.node, st = styleOf(el), kids = jsxKids(el);
    // 1. row with Text + other element, Text cannot shrink/wrap
    if (/'row'|"row"/.test(st.flexDirection || '') && kids.length >= 2 && !/'wrap'/.test(st.flexWrap || '')) {
      for (const k of kids) {
        if (!TEXTY.has(nameOf(k))) continue;
        const ks = styleOf(k);
        const canShrink = ks.flex !== undefined || ks.flexShrink !== undefined || hasAttr(k, 'numberOfLines') || hasAttr(k, 'adjustsFontSizeToFit');
        const textLen = k.children.filter((c) => c.type === 'JSXText').map((c) => c.value.trim()).join(' ');
        if (!canShrink && !okAt(k) && (textLen.length > 6 || k.children.some((c) => c.type === 'JSXExpressionContainer')))
          report.push(`${path.relative(R, file)}:${line(k)}  ROW-OVERFLOW  "${(textLen || '{…}').slice(0, 40)}"`);
      }
    }
    // 1b. row whose child box (column of text) can't shrink: the box pushes past the edge
    if (/'row'|"row"/.test(st.flexDirection || '') && kids.length >= 2 && !/'wrap'/.test(st.flexWrap || '')) {
      const containsText = (n) => jsxKids(n).some((c) => TEXTY.has(nameOf(c)) || containsText(c));
      // a flexible sibling (flex / flexShrink) gives way first, so the box keeps its size
      const flexibleSibling = (k) => kids.some((o) => o !== k && (styleOf(o).flex !== undefined || styleOf(o).flexShrink !== undefined));
      for (const k of kids) {
        if (flexibleSibling(k)) continue;
        if (TEXTY.has(nameOf(k)) || !/^(View|Animated\.View)$/.test(nameOf(k)) || okAt(k)) continue;
        const ks = styleOf(k);
        if (ks.flex !== undefined || ks.flexShrink !== undefined || ks.width !== undefined || ks.maxWidth !== undefined) continue;
        if (/'absolute'/.test(ks.position || '')) continue;
        // only columns of text: every direct child is Text (or a row of icon + text)
        const direct = jsxKids(k);
        if (!direct.length || !containsText(k)) continue;
        const texts = direct.filter((c) => TEXTY.has(nameOf(c)));
        const allShrinkable = texts.every((t) => { const ts = styleOf(t); return hasAttr(t, 'numberOfLines') || hasAttr(t, 'adjustsFontSizeToFit') || hasAttr(t, 'maxFontSizeMultiplier'); });
        if (texts.length && !allShrinkable)
          report.push(`${path.relative(R, file)}:${line(k)}  ROW-BOX-OVERFLOW  text box in a row can't shrink`);
      }
    }
    // 2. fixed-height box directly containing text
    if (!okAt(el) && isNum(st.height) && textOnlyKids(el).some((k) => !hasAttr(k, 'maxFontSizeMultiplier')) && !hasAttr(el, 'numberOfLines'))
      report.push(`${path.relative(R, file)}:${line(el)}  FIXED-HEIGHT(${st.height})  text inside <${nameOf(el)}>`);
    // 3. Text with its own fixed width
    if (!okAt(el) && TEXTY.has(nameOf(el)) && isNum(st.width) && !hasAttr(el, 'numberOfLines') && !hasAttr(el, 'adjustsFontSizeToFit') && !hasAttr(el, 'maxFontSizeMultiplier'))
      report.push(`${path.relative(R, file)}:${line(el)}  FIXED-WIDTH-TEXT(${st.width})`);
  } });
}
if (report.length) {
  console.log(report.join('\n'));
  console.error(`\n✗ ${report.length} large-text layout issue(s) in ${files.length} files (see header of scripts/check-large-text.cjs for fixes)`);
  process.exit(1);
}
console.log(`✓ No large-text layout issues in ${files.length} files`);
