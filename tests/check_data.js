// 問題データの 点検（正解の 検算・選択肢・学年・書きまちがい）
//   使い方： node tests/check_data.js
// ブラウザを 使わずに すぐ 動く。index.html を 直す前にも 後にも 実行する。
const DATA = require('../data.js');

let pass = 0, fail = 0; const bad = [];
const ok = (c, m) => { if (c) pass++; else { fail++; bad.push(m); } };

// ---------- 分数で 正確に 計算する（小数の 丸めごさを 出さない） ----------
const G = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
function R(n, d = 1n) { if (d === 0n) throw Error('0で わった'); if (d < 0n) { n = -n; d = -d; } const g = G(n, d) || 1n; return { n: n / g, d: d / g }; }
const add = (x, y) => R(x.n * y.d + y.n * x.d, x.d * y.d), sub = (x, y) => R(x.n * y.d - y.n * x.d, x.d * y.d);
const mul = (x, y) => R(x.n * y.n, x.d * y.d), div = (x, y) => R(x.n * y.d, x.d * y.n);
const eq = (x, y) => x.n === y.n && x.d === y.d;
const dec = s => { const [i, f = ''] = s.split('.'); return R(BigInt(i + f), 10n ** BigInt(f.length)); };
const isInt = x => x.d === 1n;

// calc 式： 数・+ - * / ( ) と gcd lcm ceil divmod time
function evalCalc(src) {
  const toks = src.match(/\d+(?:\.\d+)?|[a-z]+|[-+*/(),]/g); let i = 0;
  const peek = () => toks[i], next = () => toks[i++];
  function prim() {
    const t = next();
    if (t === '(') { const v = expr(); next(); return v; }
    if (t === '-') return sub(R(0n), prim());
    if (/^\d/.test(t)) return dec(t);
    // 関数
    next(); const args = [expr()]; while (peek() === ',') { next(); args.push(expr()); } next();
    if (t === 'gcd') return R(G(args[0].n, args[1].n));
    if (t === 'lcm') return R(args[0].n * args[1].n / G(args[0].n, args[1].n));
    if (t === 'ceil') { const x = args[0]; return R((x.n + x.d - 1n) / x.d); }
    if (t === 'divmod') return { s: `${args[0].n / args[1].n}あまり${args[0].n % args[1].n}` };
    if (t === 'time') { const m = Number(args[0].n) * 60 + Number(args[1].n) + Number(args[2].n); return { s: `${Math.floor(m / 60)}時${m % 60}分` }; }
    throw Error('しらない 関数 ' + t);
  }
  function term() { let v = prim(); while (peek() === '*' || peek() === '/') v = next() === '*' ? mul(v, prim()) : div(v, prim()); return v; }
  function expr() { let v = term(); while (peek() === '+' || peek() === '-') v = next() === '+' ? add(v, term()) : sub(v, term()); return v; }
  const v = expr(); if (i !== toks.length) throw Error('式の のこり ' + toks.slice(i).join('')); return v;
}

// 表示の 文字 → 値（"1[3/4]"・"[3/4]"・"0.6"・"2500万"・"3億2000万"）。値に ならなければ null
function val(s) {
  s = String(s).replace(/\s/g, '');
  let m;
  if ((m = s.match(/^(\d+)?\[(\d+)\/(\d+)\]$/))) return add(R(BigInt(m[1] || 0)), R(BigInt(m[2]), BigInt(m[3])));
  if (/^\d+(\.\d+)?$/.test(s)) return dec(s);
  if ((m = s.match(/^(?:(\d+)億)?(?:(\d+)万)?(\d+)?$/)) && (m[1] || m[2])) return R(BigInt(m[1] || 0) * 100000000n + BigInt(m[2] || 0) * 10000n + BigInt(m[3] || 0));
  return null;
}
const plain = s => String(s).replace(/\{([^|{}]+)\|[^{}]+\}/g, '$1');   // ふりがなを とった 文字
const same = (calc, s) => calc.s !== undefined ? calc.s === plain(s).replace(/\s/g, '') : (val(s) && eq(val(s), calc));

// ---------- 点検 ----------
const ids = new Set(), perGrade = {}, manual = [];
const rubyOK = s => !/[{}]/.test(String(s).replace(/\{[^|{}]+\|[^{}]+\}/g, '')) && !/[\[\]]/.test(String(s).replace(/\d*\[[^\[\]\/]+\/[^\[\]]+\]/g, ''));
for (const st of DATA.stages) {
  ok(/^g[1-6]-/.test(st.id) && +st.id[1] === st.grade, `${st.id}：ステージの id と 学年が あう`);
  ok(st.qs.length === 5, `${st.id}：1ステージ 5問（${st.qs.length}）`);
  ok(st.monster && st.monster.em && st.monster.name, `${st.id}：モンスターが ある`);
  perGrade[st.grade] = (perGrade[st.grade] || 0) + st.qs.length;
  let lastD = 0;
  for (const q of st.qs) {
    const tag = q.id;
    ok(!ids.has(q.id), `${tag}：id が かさならない`); ids.add(q.id);
    ok(q.id.startsWith(st.id + '-'), `${tag}：id が ステージの 中に ある`);
    ok([1, 2, 3, 4].includes(q.d) && q.d >= lastD, `${tag}：むずかしさ 1〜4、やさしい じゅん`); lastD = q.d;
    ok(q.t === 'c' || q.t === 'n', `${tag}：形式は c（4択）か n（数字入力）`);
    ok(q.q && q.a !== undefined && q.h && q.h.length === 2 && q.ex, `${tag}：問題・答え・ヒント2つ・解説が ある`);
    for (const s of [q.q, q.ex, ...(q.h || []), ...(q.ch || []), ...Object.values(q.w || {})]) ok(rubyOK(s), `${tag}：ふりがな・分数の 書き方が 正しい「${s}」`);
    if (q.t === 'n') {
      ok(/^\d+(\.\d+)?$/.test(q.a), `${tag}：数字入力の 答えは 数字だけ（${q.a}）`);
      ok((q.ch || []).every(c => /^\d+(\.\d+)?$/.test(c)), `${tag}：数字入力の 4択（たすけ用）は 数字だけ`);
    }
    // 数字入力の 問題も、たすけで 4択・2択に なるので 選択肢を もつ
    ok(Array.isArray(q.ch) && q.ch.length === 4 && new Set(q.ch).size === 4, `${tag}：選択肢が 4つで かさならない`);
    ok((q.ch || []).includes(q.a), `${tag}：答えが 選択肢の 中に ある`);
    ok(q.w && Object.keys(q.w).length >= 1, `${tag}：まちがいヒントが 1つ以上（2択の ときに のこす 選択肢）`);
    for (const k of Object.keys(q.w || {})) ok((q.ch || []).includes(k) && k !== q.a, `${tag}：まちがいヒント「${k}」は まちがいの 選択肢`);
    if (q.calc) {
      let c; try { c = evalCalc(q.calc); } catch (e) { ok(false, `${tag}：calc が 計算できる（${e.message}）`); continue; }
      ok(same(c, q.chk !== undefined ? q.chk : q.a), `${tag}：答え ${q.chk || q.a} ＝ 検算 ${q.calc}（${c.s || (c.n + (c.d > 1n ? '/' + c.d : ''))}）`);
      // 4択：値として 正解と 等しい 選択肢が ほかに ない（例：[3/4] と [6/8] が 両方 ある、など）
      if (c.s === undefined) { const n = q.ch.filter(x => val(x) && eq(val(x), c)).length; ok(n === 1, `${tag}：正解と 同じ 値の 選択肢は 1つだけ（${n}）`); }
    } else manual.push(q.id);
  }
}
for (const g of [1, 2, 3, 4, 5, 6]) ok(perGrade[g] === 30, `${g}年：30問（${perGrade[g]}）`);
ok(ids.size === 180, `合計 180問（${ids.size}）`);

// ---------- 1・2年の 漢字（ふりがなの ない 漢字） ----------
// 1年：漢字を 使わない（ひらがな・カタカナ・すうじ）。2年：1年で 習う 漢字（学年別漢字配当表 1年の 80字）まで
const KANJI1 = '一右雨円王音下火花貝学気九休玉金空月犬見五口校左三山子四糸字耳七車手十出女小上森人水正生青夕石赤千川先早草足村大男竹中虫町天田土二日入年白八百文木本名目立力林六';
ok([...KANJI1].length === 80 && new Set(KANJI1).size === 80, '1年の 漢字の 表は 80字');
for (const st of DATA.stages.filter(s => s.grade <= 2)) {
  const texts = [st.unit, st.monster.name, DATA.areas[st.grade].name];
  for (const q of st.qs) texts.push(q.q, q.ex, q.u || '', ...q.h, ...q.ch, ...Object.keys(q.w), ...Object.values(q.w));
  const bare = texts.map(t => String(t).replace(/\{[^|{}]+\|[^{}]+\}/g, '')).join('');
  const kanji = [...new Set(bare.match(/[\u4e00-\u9fff々]/g) || [])];
  const over = st.grade === 1 ? kanji : kanji.filter(k => !KANJI1.includes(k));
  ok(over.length === 0, `${st.id}：${st.grade === 1 ? 'ふりがなの ない 漢字を 使わない' : '1年の 漢字 いがいは ふりがなつき'}${over.length ? '（' + over.join('') + '）' : ''}`);
}

console.log(`問題データ：${pass} 件 OK、${fail} 件 NG`);
bad.forEach(m => console.log('  ✘', m));
console.log(`計算で 検算 できない（人が 確認する）問題：${manual.length}問\n  ${manual.join(', ')}`);
module.exports = { evalCalc, val };
if (require.main === module) process.exit(fail ? 1 : 0);
