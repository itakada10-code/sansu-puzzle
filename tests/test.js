// 算数ワールドの 動作テスト
//   使い方： cd sansu-puzzle && node tests/test.js
//   （tests/shots/ に スクリーンショットを 保存する。数分 かかるので バックグラウンドで 実行してよい）
const { chromium, devices } = require('playwright');
const http = require('http');
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');
const SHOTS = path.join(__dirname, 'shots');
fs.mkdirSync(SHOTS, { recursive: true });
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.webmanifest': 'application/manifest+json' };

let pass = 0, fail = 0;
const ok = (cond, msg) => { if (cond) { pass++; console.log('  ✔', msg); } else { fail++; console.log('  ✘', msg); } };

function serve() {
  return new Promise(res => {
    const srv = http.createServer((req, r) => {
      let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
      const f = path.join(ROOT, p);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); return r.end(); }
      r.writeHead(200, { 'Content-Type': TYPES[path.extname(f)] || 'application/octet-stream' }); fs.createReadStream(f).pipe(r);
    }).listen(0, () => res(srv));
  });
}

async function tap(page, sel) { const l = page.locator(sel).first(); await l.scrollIntoViewIfNeeded(); const b = await l.boundingBox(); await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.waitForTimeout(80); }
const sayText = page => page.locator('#say').innerText();
const cur = page => page.evaluate(() => { const q = window.__sansu.curQ(), B = window.__sansu.B; return q ? { id: q.id, t: q.t, a: q.a, ch: q.ch, h: q.h, w: q.w || {}, d: q.d, form: B.form, hearts: B.hearts, skill: B.skill } : null; });
const player = page => page.evaluate(() => { const S = window.__sansu.S; return JSON.parse(JSON.stringify(S.players[S.cur])); });
// クリアの あとの まど（しんか → レベルアップ）を ぜんぶ とじる。しんかの まどの 文を かえす
async function closeAfterClear(page, useTap) { const seen = []; for (let i = 0; i < 4 && await page.locator('.ov').count(); i++) { const t = await page.locator('.ov').innerText(); if (t.includes('しんか！')) { seen.push(t); if (!evoShot) { evoShot = true; await page.screenshot({ path: `${SHOTS}/24_evolution.png` }); } } useTap ? await tap(page, '.ov .btn') : await page.locator('.ov .btn').click(); await page.waitForTimeout(80); } return seen; }
let evoShot = false;
async function waitIdle(page) { for (let i = 0; i < 40; i++) { if (!(await page.evaluate(() => window.__sansu.busy))) return; await page.waitForTimeout(60); } }
// 数字キーで 入力して「けってい」
async function typeAns(page, s, useTap) {
  for (const ch of s) { const sel = `[data-k="${ch}"]`; useTap ? await tap(page, sel) : await page.locator(sel).click(); }
  useTap ? await tap(page, '[data-k="go"]') : await page.locator('[data-k="go"]').click();
}
// 4択で 文字が 同じ 選択肢を おす
async function choose(page, q, text, useTap) { const k = q.ch.indexOf(text); useTap ? await tap(page, `[data-ch="${k}"]`) : await page.locator(`[data-ch="${k}"]`).click(); }
// いまの 形（入力／4択）に 合わせて 正しい 答えを 出す
async function answerRight(page, useTap) { const q = await cur(page); if (q.form === 'n') await typeAns(page, q.a, useTap); else await choose(page, q, q.a, useTap); await waitIdle(page); return q; }
const wrongOf = q => q.form === 'n' ? String(Number(q.a) + 1) : q.ch.find(c => c !== q.a);
async function wrong(page, q, v, useTap) { if (q.form === 'n') await typeAns(page, v, useTap); else await choose(page, q, v, useTap); await page.waitForTimeout(100); await waitIdle(page); }
const hearts = page => page.evaluate(() => window.__sansu.B.hearts);

(async () => {
  const srv = await serve();
  const base = `http://127.0.0.1:${srv.address().port}/index.html`;
  const browser = await chromium.launch();
  const external = [], errors = [];
  const watch = p => { p.on('request', r => { if (!r.url().startsWith('http://127.0.0.1')) external.push(r.url()); }); p.on('pageerror', e => errors.push(e.message)); p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); }); };

  // ===== 0. 正解の はんてい（全180問） =====
  console.log('\n[はんてい] 全問の 正解・まちがいの はんてい');
  {
    const ctx = await browser.newContext({ serviceWorkers: 'block' }); const p = await ctx.newPage(); watch(p);
    await p.goto(base); await p.waitForTimeout(200);
    const r = await p.evaluate(() => {
      const { judge, QS } = window.__sansu, bad = [];
      for (const q of Object.values(QS)) {
        if (!judge(q, q.a)) bad.push(q.id + ':正解が ×');
        if (q.t === 'c') { for (const c of q.ch) if (c !== q.a && judge(q, c)) bad.push(q.id + ':まちがいが ○ ' + c); }
        else {
          for (const w of [String(Number(q.a) + 1), String(Number(q.a) * 10), '', '.', q.a + '1']) if (w !== q.a && Number(w) !== Number(q.a) && judge(q, w)) bad.push(q.id + ':まちがいが ○ ' + w);
          if (q.a.includes('.') && !judge(q, q.a + '0')) bad.push(q.id + ':末尾の 0 で ×');
          if (!judge(q, '0' + q.a) ) bad.push(q.id + ':前の 0 で ×');
        }
      }
      return { n: Object.keys(QS).length, bad };
    });
    ok(r.n === 180 && r.bad.length === 0, `全${r.n}問：正解は ○、まちがいの 選択肢・ちがう 数は ×、0.30 と 0.3 は 同じ あつかい${r.bad.length ? '：' + r.bad.join(' ') : ''}`);
    await ctx.close();
  }

  // ===== 1. 携帯（縦）で はじめから =====
  console.log('\n[携帯・縦] iPhone SE 第3世代（375×667）');
  const phone = await browser.newContext({ ...devices['iPhone SE (3rd gen)'], serviceWorkers: 'block' });
  const page = await phone.newPage(); watch(page);
  await page.goto(base); await page.waitForTimeout(300);
  ok((await page.locator('.logo').innerText()).includes('ワールド'), 'タイトル画面が 出る');
  ok(await page.locator('.logo ruby').count() >= 1, 'さいしょの 画面は 1年生でも 読めるように ふりがなつき');
  await page.screenshot({ path: `${SHOTS}/01_title.png` });
  await tap(page, '[data-act="slots"]');
  ok(await page.locator('[data-slot]').count() === 3 && await page.locator('text=あたらしく はじめる').count() === 3, 'ぼうけんしゃの 枠が 3つ（名前の 入力は ない）');
  ok(await page.locator('input').count() === 0, '文字を 入力する らんが ない（個人情報を 入れない）');
  await tap(page, '[data-slot="0"]');
  await page.screenshot({ path: `${SHOTS}/02_grade.png` });
  await tap(page, '[data-g="3"]');
  await tap(page, '[data-h="archer"]'); await tap(page, '[data-c="#93df78"]');
  await page.screenshot({ path: `${SHOTS}/03_hero.png` });
  await tap(page, '#go');
  const p0 = await player(page);
  ok(p0.grade === 3 && p0.hero === 'archer' && p0.color === '#93df78' && p0.exp === 0, '3年・ゆみつかい・みどりで はじまる');
  ok(await page.locator('text=ようこそ').count() === 1, 'ホームに はじめての あいさつ');
  await page.screenshot({ path: `${SHOTS}/04_home.png` });

  await tap(page, '[data-act="select"]');
  ok(await page.locator('.grade-h').count() === 3 && (await page.locator('.grade-h').first().innerText()).includes('3年'), '3年は 3年が 先頭、1・2年は ふくしゅうで 出る');
  ok(await page.locator('[data-stage]').count() === 18 && await page.locator('[data-stage^="g3-"]').count() === 6, '3年の ステージは 6つ（1・2年の ふくしゅうと あわせて 18）');
  await page.screenshot({ path: `${SHOTS}/05_select.png` });
  await tap(page, '[data-stage="g3-kake"]'); await page.waitForTimeout(200);
  ok((await sayText(page)).includes('キノコンが あらわれた'), 'モンスターが あらわれる');
  await page.screenshot({ path: `${SHOTS}/06_battle_input.png` });

  // --- 1問目（数字入力）：3回 まちがえる → ヒント1 → ヒント2 → ひとやすみ → 解説 ---
  await page.evaluate(() => window.__sansu.setRand(() => 1));   // ぼうぎょで ふせぐ ことが ない ように
  let q = await cur(page);
  ok(q.id === 'g3-kake-1' && q.form === 'n' && q.hearts === 3, '1問目は 数字入力、ハートは 3つ');
  ok(await page.locator('#hearts span:not(.lost)').count() === 3, 'ハートが 3つ 見える');
  await typeAns(page, '68', true); await page.waitForTimeout(100);
  ok((await sayText(page)).includes('ヒント1') && (await sayText(page)).includes(q.h[0].slice(0, 6)), 'まちがえると ヒント1');
  await waitIdle(page);
  ok(await hearts(page) === 2, 'まちがえると モンスターの 反撃で ハートが 1つ へる');
  let pp = await player(page);
  ok(pp.exp === 0 && pp.coins === 0, 'まちがえても けいけんち・コインは へらない');
  ok((await page.evaluate(() => document.getElementById('gauge').style.width)) === '100%', 'まちがえても モンスターは 回復しない');
  await page.screenshot({ path: `${SHOTS}/07_hint1.png` });
  await typeAns(page, '70', true); await waitIdle(page);
  ok((await sayText(page)).includes('ヒント2') && await hearts(page) === 1, '2回目は ヒント2、ハートは のこり 1つ');
  await typeAns(page, '6.9', true); await page.waitForTimeout(100); await waitIdle(page);
  ok(await page.locator('.ov:has-text("ひとやすみ")').count() === 1, 'ハートが 0に なったら「ひとやすみ」（負けには ならない）');
  await page.screenshot({ path: `${SHOTS}/07b_rest.png` });
  await tap(page, '.ov .btn');
  ok(await hearts(page) === 3, 'ひとやすみ したら ハートが ぜんぶ もどる');
  ok(await page.locator('.ov:has-text("こたえ")').count() === 1 && (await page.locator('.ov').innerText()).includes('69'), '3回目は 答えと 解説の まど');
  await page.screenshot({ path: `${SHOTS}/08_explain.png` });
  await tap(page, '.ov .btn');
  q = await cur(page);
  ok(q.id === 'g3-kake-2', '解説の あとは つぎの 問題へ');

  // --- 2問目（4択）：よくある 誤解の ヒント → 正解 ---
  await choose(page, q, '8', true); await page.waitForTimeout(100);
  ok((await sayText(page)).includes(q.w['8']), '4択で まちがえると、選んだ 答えに 合わせた ヒント');
  await waitIdle(page);
  ok(await page.locator('[data-ch="1"]').isDisabled(), 'まちがえた 選択肢は おせなく なる');
  await page.screenshot({ path: `${SHOTS}/09_choice_hint.png` });
  await choose(page, q, '0', true);
  await page.waitForTimeout(300);
  ok((await sayText(page)).includes('せいかい'), '正かいすると ほめて、解説を 1行 出す');
  await page.screenshot({ path: `${SHOTS}/10_attack.png` });
  await waitIdle(page);
  pp = await player(page);
  ok(pp.exp === 10 && pp.coins === 5, `正かいで けいけんち +10・コイン +5（${pp.exp}・${pp.coins}）`);
  ok((await page.evaluate(() => document.getElementById('gauge').style.width)) === '80%', 'まほうゲージが 5分の1 へる');

  // --- 3・4問目で コンボ、5問目（応用）で 必殺技 ---
  await answerRight(page, true);
  q = await cur(page);
  if (q.t === 'n') await typeAns(page, q.a, true); else await choose(page, q, q.a, true);
  await page.waitForTimeout(250);
  ok((await page.locator('.banner').innerText().catch(() => '')).includes('コンボ'), '2問 つづけて 正かいで コンボ');
  await waitIdle(page);
  q = await cur(page);
  ok(q.d === 3, '5問目は 応用（必殺技 チャンス）');
  await typeAns(page, q.a, true); await page.waitForTimeout(250);
  ok((await page.locator('.banner').innerText().catch(() => '')).includes('ひっさつ'), '応用に 正かいで 必殺技');
  await page.screenshot({ path: `${SHOTS}/11_special.png` });
  await waitIdle(page);

  // --- 再読み込みで つづきから ---
  q = await cur(page);
  ok(q.id === 'g3-kake-1', 'まちがえた 1問目が 最後に もう一度 出る');
  ok(await page.locator('text=もう一度 チャレンジ').count() === 1, '「もう一度 チャレンジ」と 表示');
  await tap(page, '[data-k="6"]');
  await page.reload(); await page.waitForTimeout(300);
  await tap(page, '[data-act="slots"]'); await tap(page, '[data-slot="0"]'); await tap(page, '[data-act="select"]');
  ok(await page.locator('[data-stage="g3-kake"]:has-text("とちゅうから")').count() === 1, 'ステージえらびに「とちゅうから」');
  await tap(page, '[data-stage="g3-kake"]'); await page.waitForTimeout(200);
  ok((await cur(page)).id === 'g3-kake-1' && (await page.locator('#disp').innerText()).includes('6'), '再読み込みしても 同じ 問題・入力中の 数字から つづく');
  await tap(page, '[data-k="9"]'); await tap(page, '[data-k="go"]'); await waitIdle(page);
  ok(await page.locator('.ov:has-text("まほうが とけた")').count() === 1 && (await page.locator('.ov').innerText()).includes('なかまに なった'), '5問 ぜんぶ 正かいで「まほうが とけて なかまに なった」');
  ok((await page.locator('.ov .stars').innerText()) === '★☆☆', 'ひとやすみ した ときは ★1つ');
  await page.screenshot({ path: `${SHOTS}/12_clear.png` });
  await tap(page, '.ov .btn');
  if (await page.locator('.ov:has-text("レベルアップ")').count()) await page.screenshot({ path: `${SHOTS}/13_levelup.png` });
  await closeAfterClear(page, true);
  pp = await player(page);
  ok(pp.cleared['g3-kake'] && pp.friends['g3-kake'] && !pp.battles['g3-kake'], 'クリアと なかまが 記録される');
  ok(pp.stats['g3-kake-1'].n === 2 && pp.stats['g3-kake-1'].f === 0 && pp.stats['g3-kake-2'].f === 0 && pp.stats['g3-kake-3'].f === 1, '1回目で 正かいしたかを 問題ごとに 記録');
  ok(pp.log.length === 9 && pp.log.every(l => l.q && 't' in l), `回答の 記録が のこる（${pp.log.length}件）`);
  ok(await page.locator('[data-stage="g3-kake"] .done:has-text("★☆☆")').count() === 1, 'ステージえらびに ★が 出る');

  // ===== 1c. まほうの光（考える 時間で たまる）・ゆみつかいの しぼりこみ =====
  console.log('\n[まほうの光・とくぎ]');
  await tap(page, '[data-stage="g3-wari"]'); await page.waitForTimeout(200);
  q = await cur(page);
  ok(q.form === 'n' && await page.locator('#help').isDisabled(), 'さいしょは 入力。まほうの光は まだ つかえない');
  ok(await page.locator('text=/のこり|秒/').count() <= 1 && !(await page.locator('#bt').innerText()).match(/\d+びょう|\d+秒/), '残り時間の 数字は 見せない');
  const h0 = await page.evaluate(() => window.__sansu.B.help); await page.waitForTimeout(1300);
  ok((await page.evaluate(() => window.__sansu.B.help)) - h0 >= 1, '考えて いる 間に まほうの光が たまる');
  await page.evaluate(() => window.__sansu.addHelp(40));
  ok(!(await page.locator('#help').isDisabled()) && (await page.locator('#help').innerText()).includes('4択に'), '3年は 40秒で まほうの光が たまり「4択に」が 光る');
  await page.screenshot({ path: `${SHOTS}/17_help_ready.png` });
  await tap(page, '#help');
  q = await cur(page);
  ok(q.form === 'c4' && await page.locator('.choices .btn').count() === 4 && await page.locator('#ton').count() === 1, '4択に なり、「入力で こたえる」ボタンも 出る');
  await page.screenshot({ path: `${SHOTS}/18_help_c4.png` });
  await page.evaluate(() => window.__sansu.addHelp(40)); await tap(page, '#help');
  q = await cur(page);
  const two = await page.locator('.choices .btn').allInnerTexts();
  ok(q.form === 'c2' && two.length === 2 && two.some(t => t.trim() === q.a) && two.some(t => t.trim() === Object.keys(q.w)[0]), '2択は「正解」と「いちばん 多い まちがい」');
  await page.screenshot({ path: `${SHOTS}/19_help_c2.png` });
  let e1 = (await player(page)).exp; await answerRight(page, true);
  ok((await player(page)).exp - e1 === 5, '2択で 正かいすると けいけんちは 50%（10 → 5）');
  q = await cur(page);
  ok(q.form === 'n' && (await page.evaluate(() => window.__sansu.B.help)) < 1, 'つぎの 問題は また 入力から、まほうの光も リセット');
  ok(await page.locator('#skill').innerText().then(t => t.includes('2')), 'ゆみつかいの とくぎは 1バトル 2回');
  await tap(page, '#skill');
  q = await cur(page);
  ok(q.form === 'c2' && q.skill === 1, 'ゆみつかい「しぼりこみ」：入力の 問題も すぐ 2択に なる');
  await page.screenshot({ path: `${SHOTS}/20_archer_skill.png` });
  await answerRight(page, true);
  await tap(page, '#skill'); await answerRight(page, true);
  q = await cur(page);
  ok(q.skill === 0 && await page.locator('#skill').isDisabled(), 'とくぎを 使い切ると おせなく なる');
  await answerRight(page, true); await answerRight(page, true);
  ok(await page.locator('.ov:has-text("まほうが とけた")').count() === 1 && (await page.locator('.ov .stars').innerText()) === '★★★', 'ハートが へらずに クリア → ★3つ（とくぎ・まほうの光を 使っても へらない）');
  await page.screenshot({ path: `${SHOTS}/21_clear_3stars.png` });
  await closeAfterClear(page, true);

  // ===== 2. 6学年 全36ステージを 通しで クリア（ぼうけんしゃ2・6年） =====
  console.log('\n[通しプレイ] 6年の ぼうけんしゃで 1〜6年の 全36ステージ');
  await tap(page, '[data-act="home"]'); await tap(page, '[data-act="slots"]');
  await tap(page, '[data-slot="1"]'); await tap(page, '[data-g="6"]'); await tap(page, '[data-h="mage"]'); await tap(page, '#go');
  await tap(page, '[data-act="select"]');
  ok(await page.locator('.grade-h').count() === 6 && (await page.locator('.grade-h').first().innerText()).includes('6年'), '6年は 6年が 先頭、1〜5年も ふくしゅうで 出る');
  const allIds = await page.evaluate(() => DATA.stages.map(s => s.id));
  let firstIsAns = 0, firstAll = 0, mageInputs = 0; const evos = [], lvs = [];
  for (const sid of allIds) {
    await page.locator(`[data-stage="${sid}"]`).click(); await page.waitForTimeout(100);
    let n = 0;
    while (await page.evaluate(() => !!window.__sansu.B) && n < 12) {
      const q = await cur(page);
      if (q.form === 'n') mageInputs++;
      const first = (await page.locator('.choices .btn').first().innerText().catch(() => '')).trim();
      if (first) { firstAll++; if (first === q.a || first.replace(/\s/g, '') === q.a.replace(/\s/g, '')) firstIsAns++; }
      await answerRight(page, false); n++;
    }
    const cleared = await page.locator('.ov:has-text("まほうが とけた")').count() === 1;
    ok(cleared && n === 5, `${sid}：5問 正かいで クリア`);
    evos.push(...await closeAfterClear(page, false)); lvs.push(await page.evaluate(() => window.__sansu.levelOf(window.__sansu.S.players[1].exp)));
  }
  {
    const want = await page.evaluate(lvs => lvs.map(l => window.__sansu.evoOf(l)).filter((s, i, a) => i > 0 && s > a[i-1]).length + (window.__sansu.evoOf(lvs[0]) > 1 ? 1 : 0), lvs);
    const names = await page.evaluate(() => DATA.heroes.mage.evo.map(n => n.replace(/\{([^|]+)\|[^}]+\}/g, '$1')));
    ok(evos.length === want && want >= 3, `レベルが しんかの 境目を こえた ときだけ「しんか！」が 出る（${evos.length}回、さいごは Lv ${lvs[lvs.length-1]}）`);
    ok(evos.every((t, i) => t.includes(names[i + 1].slice(-3))), `しんか後の よび名が じゅんばんどおり（${evos.map(t => (t.match(/(\S+)\s*に しんかした/) || [])[1]).join('→')}）`);
  }
  pp = await player(page);
  ok(Object.keys(pp.friends).length === 36, `なかまが 36体 ぜんぶ そろう`);
  ok(mageInputs === 0, 'まほうつかいは はじめから 4択（入力の 画面が 出ない）');
  ok(firstIsAns / firstAll < 0.45, `選択肢の ならびは 毎回 まぜる（いちばん 上が 正解だった 割合 ${Math.round(firstIsAns / firstAll * 100)}%）`);
  // まほうつかいは 4択で 答えるので、入力の 問題は 70%、4択の 問題は 100%（ここでは 計算を テストの 中で べつに 行う）
  const expect = await page.evaluate(() => DATA.stages.reduce((s, st) => s + st.qs.reduce((t, q) => t + Math.round(DATA.reward[q.d].exp * (q.t === 'n' ? 0.7 : 1)), 0), 0));
  ok(pp.exp === expect, `けいけんちの 合計が 正しい（${pp.exp}／${expect}）`);
  ok(Object.values(pp.stars).every(v => v === 3) && Object.keys(pp.stars).length === 36, 'まちがえずに クリアした ステージは みんな ★3');
  await page.locator('[data-act="home"]').click();
  await page.locator('[data-act="friends"]').click();
  ok(await page.locator('.zk-card.unk').count() === 0, 'なかま図鑑に「？」が のこらない');
  await page.screenshot({ path: `${SHOTS}/14_friends.png` });
  await page.locator('[data-act="home"]').click(); await page.locator('[data-act="status"]').click();
  ok(await page.locator('table.rec tr').count() === 36, 'つよさ画面に 単元ごとの 正かい率（6年は 6学年 36単元）');
  {
    const st = await page.evaluate(() => window.__sansu.evoOf(window.__sansu.levelOf(window.__sansu.S.players[1].exp)));
    ok(await page.locator('.zukan .z').count() === 5 && await page.locator('.zukan .hero.locked').count() === 5 - st && await page.locator('.zukan .z.now').count() === 1, `しんかずかん：5だんかい、まだの すがたは かげ（いま ${st}だんかい）`);
    ok(await page.locator('.zukan .z:has-text("？？？")').count() === 5 - st, 'まだの すがたの 名前は「？？？」');
  }
  await page.screenshot({ path: `${SHOTS}/15_status.png` });
  // もう一度 遊ぶと けいけんちは 半分
  await page.locator('[data-act="home"]').click(); await page.locator('[data-act="select"]').click();
  await page.locator('[data-stage="g6-hi"]').click(); const e0 = (await player(page)).exp; await answerRight(page, false);
  ok((await player(page)).exp - e0 === 5, '一度 正かいした 問題は けいけんち 半分（ずっと 同じ 問題で かせがない）');
  // まほうつかいの「まほうの たて」と、ぼうぎょ力
  await page.evaluate(() => window.__sansu.setRand(() => 1));
  q = await cur(page);
  await page.locator('#skill').click(); await page.waitForTimeout(100);
  ok(await page.locator('#hearts .sh').count() === 1, 'まほうつかい「まほうの たて」：たてが 出る');
  await wrong(page, q, wrongOf(q), false);
  ok(await hearts(page) === 3 && await page.locator('#hearts .sh').count() === 0, 'たてが 反撃を 1回 ふせぐ（ハートが へらない）');
  await wrong(page, await cur(page), (await cur(page)).ch.filter(c => c !== q.a)[1], false);
  ok(await hearts(page) === 2, 'たてが ないと ハートが へる');
  await page.evaluate(() => window.__sansu.setRand(() => 0));
  await wrong(page, await cur(page), (await cur(page)).ch.filter(c => c !== q.a)[2], false);
  ok(await hearts(page) === 2, `ぼうぎょ力が 高いと ときどき 反撃を ふせぐ（Lv ${await page.evaluate(() => window.__sansu.levelOf(window.__sansu.S.players[1].exp))}）`);
  await page.evaluate(() => window.__sansu.setRand(Math.random));
  await page.screenshot({ path: `${SHOTS}/22_mage_shield.png` });
  ok(await page.locator('.ov:has-text("こたえ")').count() === 1, '3回 まちがえたら 解説（まほうつかいでも 同じ）');
  await page.locator('.ov .btn').click();
  await page.locator('[data-act="select"]').click();
  await page.locator('[data-act="home"]').click();

  // おうちの人メニュー（長おし）
  const cdp = await phone.newCDPSession(page);
  const g = await page.locator('#gear').boundingBox();
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: g.x + 30, y: g.y + 30 }] });
  await page.waitForTimeout(700);
  ok(await page.locator('.ov:has-text("おうちの人")').count() === 0, 'おうちの人メニューは 短い おしでは 開かない');
  await page.waitForTimeout(1500);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  ok(await page.locator('.ov:has-text("おうちの人")').count() === 1, '2びょう 長おしで おうちの人メニュー');
  ok(await page.locator('.ov table.rec tr').count() === 36, 'おうちの人メニューに 全単元の 正かい率');
  await page.screenshot({ path: `${SHOTS}/16_parent.png` });
  await page.locator('#force').click();
  await page.locator('[data-pg="4"]').click(); await page.locator('.ov .btn:has-text("とじる")').click();
  await page.locator('[data-act="select"]').click();
  ok(await page.locator('.grade-h').count() === 4, '学年を 4年に すると 4年と 1〜3年だけ 出る');
  await page.locator('[data-stage="g4-wari"]').click(); await page.waitForTimeout(150);
  ok((await cur(page)).form === 'n' && await page.locator('#disp').count() === 1, 'おうちの人メニューで「さいしょは 入力」に すると、まほうつかいも 入力から');
  await page.locator('[data-act="select"]').click();
  // せんし：考える 時間が 長い・「見ぬく」
  await page.locator('[data-act="home"]').click(); await page.locator('[data-act="slots"]').click();
  await page.locator('[data-slot="2"]').click(); await page.locator('[data-g="4"]').click(); await page.locator('[data-h="warrior"]').click(); await page.locator('#go').click();
  await page.locator('[data-act="select"]').click(); await page.locator('[data-stage="g4-wari"]').click(); await page.waitForTimeout(150);
  await page.evaluate(() => window.__sansu.addHelp(40));
  ok(await page.locator('#help').isDisabled(), 'せんしは まほうの光が たまるまで 長め（4年：35秒×1.5）');
  await page.evaluate(() => window.__sansu.addHelp(13));
  ok(!(await page.locator('#help').isDisabled()), 'せんしは 52.5秒で まほうの光が たまる');
  await page.locator('#skill').click(); await page.waitForTimeout(100);
  ok((await page.locator('#disp').innerText()).includes('2□'), 'せんし「見ぬく」：答えの さいしょの 1文字と けたの 数が 見える（21 → 2□）');
  await page.screenshot({ path: `${SHOTS}/23_warrior_skill.png` });
  await page.locator('#help').click();
  q = await cur(page);
  await page.locator('#skill').click(); await page.waitForTimeout(100);
  ok(await page.locator('.choices .btn').count() === 3, 'せんし「見ぬく」：4択では まちがいを 1つ けす');
  await page.locator('[data-act="select"]').click();
  // ぼうけんしゃ1 は べつの データ
  await page.locator('[data-act="home"]').click(); await page.locator('[data-act="slots"]').click(); await page.locator('[data-slot="0"]').click();
  pp = await player(page);
  ok(Object.keys(pp.friends).length === 2 && pp.grade === 3, 'ぼうけんしゃ1 と 2 の データは まざらない（1は 3年・なかま 2体）');

  // ===== 2b. 1・2年（ふりがな・とけい） =====
  console.log('\n[1・2年] ふりがな・とけい');
  {
    const ctx12 = await browser.newContext({ ...devices['iPhone SE (3rd gen)'], serviceWorkers: 'block' });
    const p1 = await ctx12.newPage(); watch(p1); await p1.goto(base);
    const K1 = '一右雨円王音下火花貝学気九休玉金空月犬見五口校左三山子四糸字耳七車手十出女小上森人水正生青夕石赤千川先早草足村大男竹中虫町天田土二日入年白八百文木本名目立力林六';
    // ふりがなの ない 漢字を さがす（1年：すべて、2年：1年の 漢字 いがい）
    const bare = async g => (await p1.evaluate(() => { const c = document.body.cloneNode(true); c.querySelectorAll('ruby,script,style').forEach(x => x.remove()); return c.textContent; })).match(/[\u4e00-\u9fff々]/g)?.filter(k => g === 1 || !K1.includes(k)) || [];
    await p1.locator('[data-act="slots"]').click(); await p1.locator('[data-slot="0"]').click();
    ok(await p1.locator('[data-g]').count() === 6 && (await p1.locator('[data-g]').first().innerText()).includes('1'), '学年えらびは 1〜6年の 6つ');
    await p1.locator('[data-g="1"]').click(); await p1.locator('#go').click();
    const seen1 = new Set((await bare(1)));
    await p1.locator('[data-act="select"]').click();
    ok(await p1.locator('.grade-h').count() === 1 && await p1.locator('[data-stage]').count() === 6, '1年は 1年の 6ステージだけ');
    (await bare(1)).forEach(k => seen1.add(k));
    for (const sid of ['g1-kazu', 'g1-tokei']) {
      await p1.locator(`[data-stage="${sid}"]`).click(); await p1.waitForTimeout(100);
      if (sid === 'g1-tokei') { ok(await p1.locator('#bt svg.clk').count() === 1, '1年「とけい」の 問題で とけいの 絵が 出る'); await p1.screenshot({ path: `${SHOTS}/25_g1_clock.png` }); }
      let n = 0;
      while (await p1.evaluate(() => !!window.__sansu.B) && n < 8) {
        const q = await cur(p1);
        if (n === 0) { await wrong(p1, q, wrongOf(q), false); (await bare(1)).forEach(k => seen1.add(k)); }
        await answerRight(p1, false); (await bare(1)).forEach(k => seen1.add(k)); n++;
      }
      for (let i = 0; i < 4 && await p1.locator('.ov').count(); i++) { (await bare(1)).forEach(k => seen1.add(k)); await p1.locator('.ov .btn').click(); await p1.waitForTimeout(60); }
    }
    for (const act of ['home', 'friends', 'home', 'status']) { await p1.locator(`[data-act="${act}"]`).click(); (await bare(1)).forEach(k => seen1.add(k)); }
    ok(seen1.size === 0, `1年の ぼうけんしゃ：画面の 漢字に みんな ふりがなが ある${seen1.size ? '（' + [...seen1].join('') + '）' : ''}`);
    ok((await p1.evaluate(() => DATA.helpWait[1])) === 60 && (await p1.evaluate(() => DATA.helpWait[2])) === 50, 'まほうの光：1年 60秒・2年 50秒');
    // 2年
    await p1.locator('[data-act="home"]').click(); await p1.locator('[data-act="slots"]').click(); await p1.locator('[data-slot="1"]').click();
    await p1.locator('[data-g="2"]').click(); await p1.locator('#go').click(); await p1.locator('[data-act="select"]').click();
    ok(await p1.locator('.grade-h').count() === 2, '2年は 2年と 1年（ふくしゅう）');
    await p1.locator('[data-stage="g2-tasu"]').click(); await p1.waitForTimeout(100);
    const q2 = await cur(p1); await wrong(p1, q2, wrongOf(q2), false);
    const seen2 = new Set(await bare(2));
    ok(seen2.size === 0, `2年の ぼうけんしゃ：1年で 習わない 漢字には ふりがな${seen2.size ? '（' + [...seen2].join('') + '）' : ''}`);
    ok(!(await p1.locator('#say ruby').allInnerTexts()).some(t => /^[一十上下]/.test(t)), '2年は 1年の 漢字（一・十・上 など）には ふりがなを つけない');
    await p1.locator('[data-act="select"]').click(); await p1.locator('[data-stage="g2-jikoku"]').click(); await p1.waitForTimeout(100);
    ok(await p1.locator('#bt svg.clk').count() === 1 && (await p1.locator('#bt').innerHTML()).includes('<rt>じ</rt>'), '2年「時こく」：とけいの 絵と、時・分に ふりがな');
    await p1.screenshot({ path: `${SHOTS}/26_g2_jikoku.png` });
    // 3年の ぼうけんしゃには ふりがなを ふやさない
    await ctx12.close();
  }

  // localStorage が つかえなくても 動く
  const ctxNoLS = await browser.newContext({ ...devices['iPhone SE (3rd gen)'], serviceWorkers: 'block' });
  const pNoLS = await ctxNoLS.newPage();
  await pNoLS.addInitScript(() => { Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } }); });
  const errNoLS = []; pNoLS.on('pageerror', e => errNoLS.push(e.message));
  await pNoLS.goto(base); await pNoLS.waitForTimeout(200);
  await pNoLS.locator('[data-act="slots"]').click(); await pNoLS.locator('[data-slot="0"]').click(); await pNoLS.locator('[data-g="5"]').click(); await pNoLS.locator('#go').click();
  await pNoLS.locator('[data-act="select"]').click(); await pNoLS.locator('[data-stage="g5-bunsu"]').click();
  await answerRight(pNoLS, false);
  ok(errNoLS.length === 0 && (await sayText(pNoLS)).includes('せいかい'), 'localStorage が つかえなくても エラーなく 遊べる');
  await ctxNoLS.close();

  // ===== 3. いろいろな 画面サイズ（いちばん 長い 問題で しらべる） =====
  const sizes = [
    ['iPhone SE3 縦', devices['iPhone SE (3rd gen)']], ['iPhone SE3 横', devices['iPhone SE (3rd gen) landscape']],
    ['iPhone 15 縦', devices['iPhone 15']], ['iPhone 15 横', devices['iPhone 15 landscape']],
    ['Galaxy S24 縦', devices['Galaxy S24']], ['Galaxy S24 横', devices['Galaxy S24 landscape']],
    ['iPad 縦', devices['iPad (gen 7)']], ['iPad 横', devices['iPad (gen 7) landscape']],
    ['Galaxy Tab S9 縦', devices['Galaxy Tab S9']], ['Galaxy Tab S9 横', devices['Galaxy Tab S9 landscape']],
  ];
  // 問題文が いちばん 長い 数字入力 と、選択肢が いちばん 長い 4択
  const longest = await page.evaluate(() => { const qs = Object.values(window.__sansu.QS); const L = s => s.replace(/\{([^|]+)\|[^}]+\}/g, '$1').length;
    const n = qs.filter(q => q.t === 'n').sort((a, b) => L(b.q) - L(a.q))[0], c = qs.filter(q => q.t === 'c').sort((a, b) => (L(b.q) + b.ch.reduce((s, x) => s + L(x), 0)) - (L(a.q) + a.ch.reduce((s, x) => s + L(x), 0)))[0];
    return [n.id, c.id]; });
  for (const [name, dev] of sizes) {
    console.log(`\n[表示] ${name}（${dev.viewport.width}×${dev.viewport.height}）`);
    const ctx = await browser.newContext({ ...dev, serviceWorkers: 'block' });
    const p = await ctx.newPage(); watch(p);
    await p.goto(base); await p.waitForTimeout(200);
    const slug = name.replace(/\s/g, '_');
    await p.locator('[data-act="slots"]').click(); await p.locator('[data-slot="0"]').click(); await p.locator('[data-g="6"]').click(); await p.locator('#go').click();
    await p.screenshot({ path: `${SHOTS}/size_${slug}_home.png` });
    const homeOut = await p.evaluate(() => [...document.querySelectorAll('.btn')].filter(el => { const r = el.getBoundingClientRect(); return r.right > innerWidth + 1 || r.bottom > innerHeight + 1 || r.left < -1; }).length);
    ok(homeOut === 0, 'ホームの ボタンが 画面に おさまる');
    for (const qid of longest) {
      // その 問題から はじまる バトルを 用意する
      await p.evaluate(id => { const S = window.__sansu.S, P = S.players[S.cur], st = window.__sansu.QS[id].stage; P.battles[st] = { order: [id], i: 0, tries: 0, ng: [], solved: [], combo: 0, exp: 0, coins: 0, lv0: 1, input: '', hearts: 3, lost: 0, rests: 0, shield: false, skill: 2, form: window.__sansu.QS[id].t === 'n' ? 'n' : 'c4', perm: [0, 1, 2, 3], off: [], help: 0 }; window.__sansu.go('battle', st); }, qid);
      await p.waitForTimeout(250);
      const m = await p.evaluate(() => {
        const vw = innerWidth, vh = innerHeight, out = [];
        const els = [...document.querySelectorAll('.qcard, #say, .scene, .choices .btn, .pad .btn, .disp, .topbar .btn, .tool, #ton')];
        for (const el of els) { const r = el.getBoundingClientRect(); if (r.left < -1 || r.top < -1 || r.right > vw + 1 || r.bottom > vh + 1) out.push(el.className || el.id); }
        const small = [...document.querySelectorAll('.choices .btn, .pad .btn, .topbar .btn, .tool, #ton')].map(b => b.getBoundingClientRect()).map(r => Math.round(Math.min(r.width, r.height)));
        const box = s => document.querySelector(s) && document.querySelector(s).getBoundingClientRect();
        const inter = (x, y) => x && y && !(x.right <= y.left || y.right <= x.left || x.bottom <= y.top || y.bottom <= x.top);
        const parts = ['.scene', '.qcard', '#say', '#ans'].map(box);
        let overlap = false; for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) if (inter(parts[i], parts[j])) overlap = true;
        return { out, min: Math.min(...small), overlap, qf: getComputedStyle(document.getElementById('bt')).getPropertyValue('--qf') };
      });
      const kind = qid === longest[0] ? '数字入力' : '4択';
      ok(m.out.length === 0, `${kind}（${qid}）：画面の 外に はみ出さない${m.out.length ? '：' + [...new Set(m.out)].join(',') : ''}`);
      ok(m.min >= 64, `${kind}：ボタンが 64px 以上（いちばん 小さい ${m.min}px、問題の 文字 ${m.qf.trim()}）`);
      ok(!m.overlap, `${kind}：場面・問題・ふきだし・答えが 重ならない`);
      await p.screenshot({ path: `${SHOTS}/size_${slug}_${kind === '4択' ? 'choice' : 'input'}.png` });
      // まちがえて ヒント（2行）が 出ても はみ出さない
      const q = await cur(p); if (q.t === 'n') await typeAns(p, wrongOf(q), false); else await choose(p, q, Object.keys(q.w)[0] || wrongOf(q), false);
      await p.waitForTimeout(150);
      const out2 = await p.evaluate(() => [...document.querySelectorAll('.qcard, #say, .choices .btn, .pad .btn, .disp')].filter(el => { const r = el.getBoundingClientRect(); return r.bottom > innerHeight + 1 || r.right > innerWidth + 1; }).map(e => e.className || e.id));
      ok(out2.length === 0 && (await sayText(p)).includes('ヒント'), `${kind}：ヒントが 出ても はみ出さない${out2.length ? '：' + out2.join(',') : ''}`);
      if (q.t === 'n') {   // まほうの光で 4択に した ときも（「入力で こたえる」ボタンつき）
        await waitIdle(p); await p.evaluate(() => window.__sansu.addHelp(999)); await p.locator('#help').click(); await p.waitForTimeout(150);
        const m3 = await p.evaluate(() => { const out = [...document.querySelectorAll('.qcard, #say, .choices .btn, #ton, .tool')].filter(el => { const r = el.getBoundingClientRect(); return r.bottom > innerHeight + 1 || r.right > innerWidth + 1; }).map(e => e.className || e.id);
          const mn = Math.min(...[...document.querySelectorAll('.choices .btn, #ton, .tool')].map(b => { const r = b.getBoundingClientRect(); return Math.round(Math.min(r.width, r.height)); })); return { out, mn }; });
        ok(m3.out.length === 0 && m3.mn >= 64, `入力 → 4択に した 画面も はみ出さず 64px 以上（${m3.mn}px）${m3.out.length ? '：' + m3.out.join(',') : ''}`);
        await p.screenshot({ path: `${SHOTS}/size_${slug}_input_to_choice.png` });
      }
    }
    await ctx.close();
  }

  console.log('\n[そのほか]');
  ok(external.length === 0, `外部への 通信が 0件${external.length ? '：' + external.join(' ') : ''}`);
  const realErr = errors.filter(e => !/manifest|favicon|Service Worker registration blocked/i.test(e));
  ok(realErr.length === 0, `エラーが ない${realErr.length ? '：' + realErr.join(' / ') : ''}`);

  // オフライン：一度 開いたあと、電波が なくても 開ける
  const ctxSW = await browser.newContext({ ...devices['iPhone 15'] });
  const pSW = await ctxSW.newPage();
  await pSW.goto(base);
  await pSW.evaluate(() => navigator.serviceWorker.ready);
  await pSW.reload(); await pSW.waitForTimeout(500);
  await ctxSW.setOffline(true);
  await pSW.reload(); await pSW.waitForTimeout(500);
  ok(await pSW.locator('[data-act="slots"]').count() === 1 && await pSW.evaluate(() => typeof DATA === 'object' && DATA.stages.length === 36), '一度 開いたあとは、電波が なくても 開ける（問題データも）');
  await ctxSW.close();

  await browser.close(); srv.close();
  console.log(`\n結果：${pass} 件 OK、${fail} 件 NG`);
  process.exit(fail ? 1 : 0);
})().catch(e => { console.error(e); process.exit(1); });
