// DATA から お題の 一覧表（docs/questions_all.md）を 作る
//   使い方： node tests/export_questions.js
const fs = require('fs'), path = require('path');
const DATA = require('../data.js');
const plain = s => String(s).replace(/\{([^|{}]+)\|[^{}]+\}/g, '$1').replace(/(\d+)\[([^\]\/]+)\/([^\]]+)\]/g, '$1と$2/$3').replace(/\[([^\]\/]+)\/([^\]]+)\]/g, '$1/$2').replace(/\|/g, '｜');
const D = { 1: '基礎', 2: '標準', 3: '応用', 4: 'ボス' };
let md = `# 算数ワールド お題の一覧（フェーズ1：各学年30問・合計120問）\n\n` +
  `このファイルは \`node tests/export_questions.js\` で data.js から自動で作る。直すときは data.js を直す。\n\n` +
  `- 形式：4択／入力（数字キーで入力）　- 難しさ：基礎＝けいけんち${DATA.reward[1].exp}・コイン${DATA.reward[1].coins}、標準＝${DATA.reward[2].exp}・${DATA.reward[2].coins}、応用＝${DATA.reward[3].exp}・${DATA.reward[3].coins}（応用で正解すると必殺技）\n` +
  `- 検算：✔＝式で自動検算済み、👀＝言葉で答える問題なので人が確認\n- まちがいヒント：その選択肢を選んだときに出る、よくある誤解ごとのヒント\n\n`;
for (const g of [3, 4, 5, 6]) {
  const a = DATA.areas[g];
  md += `## ${g}年　${a.em} ${plain(a.name)}\n\n`;
  for (const st of DATA.stages.filter(s => s.grade === g)) {
    md += `### ${plain(st.unit)}（相手：${st.monster.em} ${st.monster.name}）\n\n| # | 難 | 形式 | 問題 | 答え | ヒント1 → ヒント2 | 解説 | 検算 |\n|---|---|---|---|---|---|---|---|\n`;
    st.qs.forEach((q, i) => {
      const ans = plain(q.a) + (q.u ? ' ' + q.u : '');
      const ch = q.t === 'c' ? '<br>選択肢：' + q.ch.map(c => plain(c) === plain(q.a) ? `**${plain(c)}**` : plain(c)).join('／') : '';
      const w = q.w ? '<br>まちがいヒント：' + Object.entries(q.w).map(([k, v]) => `「${plain(k)}」→${plain(v)}`).join(' ') : '';
      md += `| ${i + 1} | ${D[q.d]} | ${q.t === 'c' ? '4択' : '入力'} | ${plain(q.q)}${ch}${w} | ${ans} | ${plain(q.h[0])} → ${plain(q.h[1])} | ${plain(q.ex)} | ${q.calc ? '✔ ' + q.calc.replace(/\*/g, '×').replace(/\//g, '÷') : '👀'} |\n`;
    });
    md += '\n';
  }
}
fs.mkdirSync(path.join(__dirname, '../docs'), { recursive: true });
fs.writeFileSync(path.join(__dirname, '../docs/questions_all.md'), md);
console.log('docs/questions_all.md を 作りました（' + DATA.stages.reduce((n, s) => n + s.qs.length, 0) + '問）');
