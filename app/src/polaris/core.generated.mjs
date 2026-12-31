// scripts/vendor-polaris.mjs が作る。手で直さない。Polaris Planner（MIT、Copyright (c) 2026 EdgeShift）の計算のうち、NoteDock が使う部分。
export const CORE_SHA256 = '1acb43bfa346e9afc58dce30058c5227e669bdf5a2a2e5f9f0d03cf20bcf545a'
export const COPIED_SHA256 = '3d77fb0091e6b8eefc8e56b513100c40dff94f23288d3b86b1f332ca796594b2'

const DEFAULTS = {
  sheetFolder: '01_計画', // 1年、四半期、月、週のノート。Periodic Notesのフォルダーと同じ
  myName: '私',
  taskFolder: '03_タスク',
  projectFolder: '02_プロジェクト',
  projectTemplate: '08_テンプレート/プロジェクト.md',
  memoFolder: '04_メモ',
  dailyFolder: '01_計画',
  dailyFormat: 'YYYY/[04_日]/YYYY-MM-DD', // 標準のデイリーノートとPeriodic Notesの書式と同じ
  autoMake: true, // 下の期間のノートを自動で作る
  autoCopy: true, // 上の短期目標を、下のターゲットに写す
  isoWeek: false, // 入れるとObsidian全体の週の数え方が変わるので、自分で選んでもらう
  heading: '今日の予定',
  dailyTemplate: '08_テンプレート/デイリーノート.md',
  homePath: 'ホーム.md',
  usualPath: 'いつもの1日.md',
  date: '', // 空なら本当の今日。デモの撮影だけで使う
  count: 3,
  style: 'question', // question：「私は、いつ、どこで、するか？」 plain：時刻と仕事
  setup: '', // '' まだ決めていない、new 配るVaultの印、chosen 案内を終えた、closed 閉じた、kept 前から使っている人
  forms: null, // 期間ごとのノートの形。{ 年, 四半期, 月, 週, 日 } の値は own（自分の形）、planner（このプラグインの形）、off（使わない）
  frame: true, // 目標の枠
  practiceSheet: false, // 実践設定シート
  showProjects: false,
  showMemos: false,
  goalHeadings: {}, // 期間ごとの、目標を書いている見出しの名前。'' は「出さない」、null は「もう一度聞く」。書き換えるときは、新しい {} に入れ直す
  asBefore: [], // 前の版（0.1.2）のまま作る期間。上げたときに入れ、その期間の形を選び直したら外す
  told: false, // ホームの「選べるようになりました」を消したか
};
const list = v => [v].flat().filter(x => x !== null && x !== undefined && x !== '');
const day = v => String(v ?? '').slice(0, 10);
const num = v => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const blank = v => v === null || v === undefined || String(v).trim() === '';
const isDone = t => t.状態 === '完了';
const visible = t => !blank(t.状態) && (isDone(t) || !list(t.tags).includes('archived'));
const doneOn = (t, date) => list(t.complete_instances).map(day).includes(date);
const CLOSED = ['待ち', '休み', '完了'];
const tidy = n => Math.round(n * 100) / 100;
const amount = v => { const m = String(v ?? '').replace(/[,，]/g, '').trim().match(/^-?\d+(\.\d+)?/); return m ? Number(m[0]) : null; };
const realDate = v => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(v + 'T00:00:00Z');
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
};
const RANK = { 急ぎ: 0, 高: 0, 通常: 1, 低: 2 };
function periodKeys(date) {
  const month = Number(date.slice(5, 7));
  return { month: `${month}月`, quarter: `Q${Math.ceil(month / 3)}` };
}
function pickToday(tasks, projects, date, count) {
  // TaskNotesの繰り返しは、その日の分だけ終えると complete_instances に日付が入る
  const open = tasks.filter(t => !isDone(t) && !doneOn(t, date));
  const chosen = open.filter(t => day(t.今日) === date);
  const doneToday = tasks.some(t => (isDone(t) || doneOn(t, date)) && day(t.今日) === date);
  if (chosen.length || doneToday) return chosen.sort((a, b) => clock(a, projects) - clock(b, projects));
  const finished = tasks.filter(t => isDone(t) && day(t.完了日) === date);
  const ready = open.filter(t => day(t.予定日) && day(t.予定日) <= date && !CLOSED.includes(projects[t.project]?.状態));
  // 今日の時刻まで決めてある仕事は、件数や同じプロジェクトかに関係なく全部出す。残りの枠に、ほかの仕事を入れる
  const fixed = ready.filter(t => day(t.予定日) === date && clockText(t.時刻));
  const used = new Set([...finished, ...fixed].map(t => t.project).filter(Boolean));
  const others = ready.filter(t => !fixed.includes(t))
    .sort((a, b) =>
      (day(a.期限) || '9999').localeCompare(day(b.期限) || '9999') ||
      (RANK[a.優先度] ?? 1) - (RANK[b.優先度] ?? 1) ||
      a.name.localeCompare(b.name, 'ja'))
    .filter(t => {
      if (!t.project) return true;
      if (used.has(t.project)) return false;
      used.add(t.project);
      return true;
    })
    .slice(0, Math.max(0, count - finished.length - fixed.length));
  return [...fixed, ...others].sort((a, b) => clock(a, projects) - clock(b, projects));
}
const usual = (task, projects, key) => task[key] || projects[task.project]?.[key] || '';
function clockText(v) {
  if (typeof v === 'number' && v < 24) return `${v}:00`;
  if (typeof v === 'number') return `${Math.floor(v / 60)}:${String(v % 60).padStart(2, '0')}`;
  return String(v || '').replace('：', ':').trim();
}
function clock(task, projects) {
  const m = clockText(usual(task, projects, '時刻')).match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : 9999;
}
const title = task => task.name.replace(/（\d{1,2}月\d{1,2}日）$/, '');
function question(task, projects, name = '私') {
  const text = clockText(usual(task, projects, '時刻'));
  const time = text.replace(/^0?(\d{1,2}):(\d{2})$/, (_, h, m) => (m === '00' ? `${h}時` : `${h}時${Number(m)}分`));
  const place = usual(task, projects, '場所');
  const minutes = num(task.timeEstimate);
  const when = [time && `${time}に`, place && `${place}で`, minutes && `${minutes}分`].filter(Boolean).join('');
  return `${name}は、${when ? when + '、' : '今日'}${title(task)}${/[うくぐすつぬぶむる]$/.test(title(task)) ? '' : 'をする'}か？`;
}
function span(task, projects) {
  const start = clock(task, projects), minutes = num(task.timeEstimate);
  if (start === 9999) return '';
  const text = n => `${Math.floor(n / 60) % 24}:${String(n % 60).padStart(2, '0')}`;
  return minutes > 0 ? `${text(start)} – ${text(start + minutes)}` : text(start);
}
function periods(date) {
  const th = new Date(weekStart(date) + 'T00:00:00Z'); th.setUTCDate(th.getUTCDate() + 3); // その週の木曜の年が、週の年になる
  const week = Math.ceil(((th - Date.UTC(th.getUTCFullYear(), 0, 1)) / 864e5 + 1) / 7);
  return { 年: date.slice(0, 4), 四半期: `${date.slice(0, 4)}-Q${Math.ceil(Number(date.slice(5, 7)) / 3)}`, 月: date.slice(0, 7), 週: `${th.getUTCFullYear()}-W${String(week).padStart(2, '0')}` };
}
const plus = (date, n) => new Date(Date.parse(date + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
function monday(week) {
  const [y, w] = week.split('-W').map(Number), first = weekStart(`${y}-01-04`);
  return plus(first, (w - 1) * 7);
}
function around(name) {
  const [y, part = ''] = name.split('-');
  const up = d => { const p = periods(d); return [p.月, p.四半期, p.年]; };
  if (!part) return { up: [], down: [1, 2, 3, 4].map(q => `${y}-Q${q}`) };
  if (part[0] === 'Q') return { up: [y], down: [2, 1, 0].map(n => `${y}-${String(part[1] * 3 - n).padStart(2, '0')}`) };
  if (part[0] === 'W') { const d = monday(name); return { up: up(plus(d, 3)), down: [0, 1, 2, 3, 4, 5, 6].map(n => plus(d, n)) }; }
  const down = []; for (let d = weekStart(`${name}-01`); plus(d, 3).slice(0, 7) <= name; d = plus(d, 7)) if (plus(d, 3).slice(0, 7) === name) down.push(periods(d).週);
  return { up: up(`${name}-01`).slice(1), down };
}
const md1 = d => `${Number(d.slice(5, 7))}/${Number(d.slice(8))}`;
const span7 = week => { const d = monday(week); return `${md1(d)}〜${md1(plus(d, 6))}`; };
function nick(name) {
  if (realDate(name)) return `${md1(name)}（${'日月火水木金土'[new Date(name + 'T00:00:00Z').getUTCDay()]}）`;
  const [y, part = ''] = name.split('-');
  return !part ? `${y}年` : part[0] === 'Q' ? `${part}（${part[1] * 3 - 2}〜${part[1] * 3}月）` : part[0] === 'W' ? `${part}（${span7(name)}）` : `${Number(part)}月`;
}
const PARTS = ['ターゲット', '重要度チェック', '具象イメージング', 'リバースプランニング', 'デイリータスク'];
const partName = v => v.normalize('NFKC').replace(/[*_`=]/g, '').replace(/^\s*\d+\s*[.)、]\s*/, '').replace(/[\s:]+$/, '').replace('具像', '具象');
const headName = v => v.replace(/\*\*|__|==|`/g, '').replace(/^\s*[\d０-９]+\s*[.)、．）](?!\d)\s*/, '').replace(/[\s:：]+$/, '').trim();
function splitGoal(text, names) {
  const m = text.match(/^([^：:]+)[：:]\s*(.*)$/), group = m && names.find(n => label(n) === label(headName(m[1])));
  return group ? { group, text: m[2].trim() } : { group: '', text };
}
const LABEL_ONLY = /^([^：:]+)[：:]$/; // 「仕事：」だけで、まだ中身がない
const label = v => String(v ?? '').normalize('NFKC').trim(); // 見出しとカテゴリーを比べるとき、全角と半角の違いを見ない
const depth = line => [...line.match(/^\s*/)[0]].reduce((n, c) => n + (c === '\t' ? 4 : c === '　' ? 2 : 1), 0); // 字下げの深さ
const unquote = line => line.replace(/^(\s*)(?:> ?)+(?:\[![^\]]+\][+-]?\s*)?/, '$1');
const ASK = /^Q[.．]/; // ひな形の問いの文
function sheetHead(line, wanted, inList) {
  const m = line.match(/^(?:(\s*)(?:[-*+]|\d+[.)])\s+)?(#{1,6})(\s*)(.+?)\s*$/), listed = !!m && m[1] !== undefined;
  if (!m || (listed && !m[3])) return null;
  const name = partName(m[4]), part = wanted ? (name === partName(wanted) ? 'ターゲット' : name === 'ターゲット' ? '' : name) : name;
  if (listed && !inList && !PARTS.includes(part)) return null;
  return { part: PARTS.includes(part) ? part : '', deep: m[2].length, spaced: !!m[3], text: m[4], listed, pad: m[1] || '' };
}
function zones(lines, wanted = '') {
  let key = '', deep = 0, inList = false, pad = 0, fence = '', at = -1;
  const line0 = i => lines[i].replace(/\r$/, ''), top = lines.length && line0(0) === '---' ? lines.findIndex((x, i) => i && line0(i) === '---') : -1;
  const out = lines.map((line, i) => {
    if (i <= top) return { key: '' };
    const f = line.match(/^\s*(`{3,}|~{3,})(.*)$/);
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length && !f[2].trim()) fence = ''; return { key, code: true }; }
    if (f && !(f[1][0] === '`' && f[2].includes('`'))) { fence = f[1]; at = i; return { key, code: true }; }
    const head = sheetHead(line, wanted, key && inList);
    if (head?.part) { key = head.part; deep = head.deep; inList = head.listed; pad = depth(head.pad); return { key, head, start: true }; }
    const was = key;
    if (head?.spaced ? head.deep <= deep : inList && line.trim() && depth(unquote(line)) <= pad) key = ''; // 箇条書きの中の見出しは、字下げが見出しの行まで戻ったら終わり
    if (!key) inList = false;
    return { key, head, closed: !key && head?.spaced ? was : '' };
  });
  return Object.assign(out, { open: fence ? at : -1 });
}
function parseSheet(text, { heading = '' } = {}) {
  const body = String(text).split('\n'), raw = {}, zone = zones(body, heading);
  const groups = []; // ターゲットの中の見出し（仕事、勉強など）ごとに分ける
  let base = null, flat = false;
  for (const [i, raw1] of body.entries()) {
    const { key, head: h, start, closed, code } = zone[i], line = unquote(raw1);
    if (code) continue;
    if (start) { raw[key] ||= []; continue; }
    if (closed === 'ターゲット' && !groups.some(g => g.items.length)) flat = true;
    // 項目の中の小見出しでは、項目を終わらせない。空白のない # はタグなので、文として読む
    if (h?.spaced) {
      if (key === 'ターゲット') { groups.push({ name: headName(h.text), items: [] }); base = null; }
      else if (key === 'リバースプランニング') raw[key].push(`\u0001${h.text}`); // 見出しで書いたリンクも読む
      continue;
    }
    if (!key) continue;
    raw[key].push(line);
    if (key !== 'ターゲット') continue;
    const text = line.replace(/^\s*(?:[-*+]|\d+[.)])(?:\s+(?:\[(?:[ xX]\]|.\](?=\s*\S))\s*)?|$)/, '').replace(/!\[\[[^\]]*\]\]/g, '').trim();
    if (!text || ASK.test(text) || /^(-{3,}|\*{3,})$/.test(text)) continue;
    base ??= depth(line);
    if (depth(line) >= base + 2) continue; // 1行目より字下げした行は、細かい中身
    if (!groups.length) groups.push({ name: '', items: [] });
    groups[groups.length - 1].items.push({ text, done: /^\s*(?:[-*+]|\d+[.)])\s+\[[xX]\]/.test(line) });
  }
  const item = line => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+(?:\[.\]\s+)?/, '').trim(), EMBED = /!\[\[([^\]|]+)[^\]]*\]\]/;
  const out = {};
  for (const k of PARTS) {
    const lines = (raw[k] || []).map(item).filter(x => x && !ASK.test(x) && !/^([-*+]|-{3,}|\*{3,})$/.test(x)), image = lines.map(x => x.match(EMBED)?.[1]).find(Boolean) || '';
    const words = lines.map(x => x.replace(new RegExp(EMBED, 'g'), '').trim()).filter(Boolean);
    out[k] = { text: words.join(' '), image, lines: words };
  }
  out.groups = groups.filter(g => g.items.length); out.names = groups.map(g => g.name).filter(Boolean); out.flat = flat;
  // 「[[2027-Q1]]」の行と、その下に字下げした短期目標。リンクの先が、次の期間のシート
  out.steps = [];
  let from = 0, inner = null, holder = '', deeper = null, last = null, aside = false;
  for (const line of raw.リバースプランニング || []) {
    const head = line[0] === '\u0001', text = item(head ? line.slice(1) : line).replace(/^\*\*(.+?)\*\*/, '$1'), d = head ? -1 : depth(line);
    const m = text.match(/^\[\[([^\]|]+)[^\]]*\]\]\s*[：:]?\s*(.*)$/);
    if (!text || ASK.test(text) || /^([-*+]|-{3,}|\*{3,})$/.test(text)) continue;
    if (head) aside = !m; // リンクのない小見出し（References）の下では、期間の名前でないリンクを短期目標に数えない
    const link = m ? m[1].split('/').pop() : '', skip = aside && (head || (m && !PERIOD.test(link) && !realDate(link)));
    const rest = m ? m[2].replace(/^（[^）]*）\s*[：:]?\s*/, '') : ''; // 「[[2027-W02]]（1/11〜1/17）」の日付は、短期目標ではない
    if (last?.link && d > from && !(m && from === -1)) {
      inner ??= d;
      if (d < inner + 2) { holder = text.match(LABEL_ONLY)?.[1] || ''; deeper = null; if (!holder) last.items.push(text); }
      else if (holder && d < (deeper ??= d) + 2) last.items.push(`${holder}：${text}`); // 「仕事：」の下に字下げして書いた短期目標
    } // もう1段下は、細かい中身
    else { from = d; inner = null; holder = ''; last = m ? { link, ...(m[1].includes('/') && { path: m[1].replace(/#.*$/, '').replace(/\.md$/, '') }), items: rest ? [rest] : [] } : { link: '', items: [text] }; if (!skip) out.steps.push(last); }
  }
  out.missing = PARTS.slice(0, 4).filter(k => !raw[k]);
  out.block = /^\s*(?:`{3,}|~{3,})\s*polaris-planner\s*\n\s*シート\s*$/m.test(String(text));
  return out;
}
function plan(sheets, date) {
  const now = periods(date), find = key => sheets.find(x => String(x.期間) === key) || null, written = x => !!x && x.data.missing.length < 4;
  const year = key => { const x = find(key); return written(x) ? x : null; }; // シートの見出しがない昔のノートは、年間計画として数えない
  const all = { 年: year(now.年), 四半期: find(now.四半期), 月: find(now.月), 週: find(now.週) };
  // 12月に来年の計画を立てた人には、始まる前から来年のシートを出す
  if (!all.年 && date.slice(5, 7) === '12') {
    const next = periods(`${Number(now.年) + 1}-01-04`);
    all.年 = year(next.年);
    if (all.年) for (const key of ['四半期', '月', '週']) all[key] ||= find(next[key]);
  }
  // 1月1〜3日は、週の数え方では前の年の最後の週に入る。その週のシートがなければ、第1週を出す
  if (!all.週 && now.週.slice(0, 4) < now.年) all.週 = find(`${now.年}-W01`);
  return Object.values(all).some(written) ? all : null;
}
const KINDS = ['年', '四半期', '月', '週', '日'];
const kindOf = name => { const part = String(name).split('-')[1] || ''; return realDate(name) ? '日' : !PERIOD.test(name) ? '' : !part ? '年' : part[0] === 'Q' ? '四半期' : part[0] === 'W' ? '週' : '月'; };
const firstDay = name => ({ 年: () => `${name}-01-01`, 四半期: () => `${around(name).down[0]}-01`, 月: () => `${name}-01`, 週: () => monday(name), 日: () => name })[kindOf(name)]();
function namesAround(kind, year) {
  const years = [year - 1, year, year + 1].map(String), months = years.flatMap(y => around(y).down.flatMap(q => around(q).down));
  if (kind === '日') { const out = []; for (let d = `${years[0]}-01-01`; d <= `${years[2]}-12-31`; d = plus(d, 1)) out.push(d); return out; }
  return { 年: years, 四半期: years.flatMap(y => around(y).down), 月: months, 週: months.flatMap(m => around(m).down) }[kind];
}
const hasBlock = (text, word) => new RegExp(`^\\s*(?:\`{3,}|~{3,})\\s*polaris-planner[ \\t]*\\r?\\n\\s*${word ? `${word}\\s*$` : '(?:`{3,}|~{3,})'}`, 'm').test(String(text));
function isPlannerNote(text, kind) {
  if (kind !== '日') return hasBlock(text, 'シート');
  const heads = new Set(); eachLine(String(text), (raw, i, h) => { if (h) heads.add(practiceKey(h[2]) === PRACTICE[0] ? PRACTICE[0] : partName(h[2])); });
  return heads.has(PRACTICE[0]) || hasBlock(text, '今日') || ['頭の中を書き出す', '今日の記録', '夜のひとこと'].every(x => heads.has(x)); // 3つは、配る日の型の見出し
}
const firstForm = ({ template = null, latest = null, count = 0, hasTemplate = false } = {}, kind) => ([template, latest].some(x => x !== null && isPlannerNote(x, kind)) ? 'planner' : count || hasTemplate ? 'own' : 'planner');
const isNewcomer = (saved, { homeBlock = false, sheetBlock = false } = {}) => (saved?.setup ? saved.setup === 'new' : !saved && !homeBlock && !sheetBlock);
function firstSettings({ saved, newcomer, found, practiceUsed = false }) {
  const forms = Object.fromEntries(KINDS.map(kind => [kind, firstForm(found[kind], kind)])), old = !newcomer;
  return { forms, autoMake: old && (saved?.autoMake ?? true), autoCopy: old && (saved?.autoCopy ?? true), frame: newcomer, practiceSheet: old && practiceUsed, showProjects: old, showMemos: old };
}
const byKind = (v, ok) => Object.fromEntries(Object.entries(v && typeof v === 'object' ? v : {}).filter(([k, x]) => KINDS.includes(k) && ok(x)));
const same = (a, b) => String(a).replace(/[\s。、]/g, '') === String(b).replace(/[\s。、]/g, '');
function above(sheet, sheets, all = sheets) {
  const at = String(sheet.file?.path || '').replace(/\.md$/, '');
  for (const up of sheets) {
    const step = up.data.steps.find(x => (x.link === sheet.name || (x.link === sheet.期間 && !all.some(y => y.name === x.link))) // 自分の書式の名前（2027年1月）でも、期間の名前でも
      && (x.path ? !at || at === x.path || at.endsWith(`/${x.path}`) : all.filter(y => y.name === x.link).length < 2 && (!sheet.vague || around(sheet.期間).up.includes(up.期間))));
    if (!step) continue;
    const goals = step.items.filter(x => !sheet.data.ターゲット.lines.some(y => same(x, y))).map(x => splitGoal(x, up.data.names)).filter(x => !sheet.data.ターゲット.lines.some(y => same(x.text, y)));
    return { sheet: up, empty: !step.items.length, goals, lacks: goals.map(x => x.text) };
  }
  return null;
}
const isPlan = data => data.block && !data.missing.includes('ターゲット') && !data.missing.includes('リバースプランニング');
function editLines(text, change) {
  const crlf = text.includes('\r\n'), before = text.replace(/\r\n/g, '\n'), lines = before.split('\n'), out = (change(lines) || lines).join('\n');
  if (out === before) return text; // 直すところがなければ、改行の混ざりもそのまま残す
  return crlf ? out.replace(/\n/g, '\r\n') : out;
}
function section(lines, name, heading = '') {
  const zone = zones(lines, heading), from = zone.findIndex(x => x.start && x.key === name);
  if (from < 0) return null;
  let end = from + 1;
  while (end < lines.length && zone[end].key === name && !zone[end].start) end++;
  if (zone.open > from && zone.open < end) end = zone.open; // 閉じていないコードブロックの中には書かない
  const { deep, listed, pad } = zone[from].head;
  return { start: from + 1, end, deep, listed, pad, code: i => !!zone[i].code };
}
function emptyRow(lines, at, from, to, base = 0) {
  for (let i = from, filled = false; i < to; i++) {
    if (at.code(i) || !lines[i].trim()) continue;
    if (!BARE.test(lines[i])) filled = true;
    else if (depth(lines[i]) <= base || (!filled && /\[ \]/.test(lines[i]))) return i;
  }
  return -1;
}
const BARE = /^\s*(?:(?:[-*+]|\d+[.)])\s*(?:\[ \]\s*)?)?$/, HEAD = /^#{1,6}\s+(.+?)\s*$/; // 空の行と、記号だけの行。「- [仮]」や「- [x]」は、人が入れたものなので空と見なさない
const jp = d => `${Number(d.slice(5, 7))}月${Number(d.slice(8))}日（${'日月火水木金土'[new Date(d + 'T00:00:00Z').getUTCDay()]}）`;
const trim = rows => { const out = [...rows]; while (out.length && !out[out.length - 1].trim()) out.pop(); return out; };
const put = (lines, at, body) => [...lines.slice(0, at.start), '', ...trim(body.slice(Math.max(0, body.findIndex(x => x.trim())))), '', ...lines.slice(at.end)];
function fillSteps(text, name, as = x => x) {
  return editLines(text, lines => {
    const at = section(lines, 'リバースプランニング');
    if (!at || at.listed) return null;
    const names = parseSheet(text).names, body = lines.slice(at.start, at.end).filter(x => !BARE.test(x)), down = [...around(name).down].reverse();
    if (body.length) return null; // 日付だけの行も、人が書いたもの
    return put(lines, at, down.flatMap(x => (realDate(x) ? [`- [[${as(x)}|${jp(x)}]]：`] : [`- [[${as(x)}]]${x.includes('W') ? `（${span7(x)}）` : ''}`, ...(names.length ? names.map(n => `\t- ${n}：`) : ['\t- '])])));
  });
}
function noTargets(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n'), at = section(lines, 'ターゲット');
  return !!at && !at.listed && lines.slice(at.start, at.end).every(x => BARE.test(x) || HEAD.test(x));
}
function inherit(text, names) {
  if (!names.length || !noTargets(text) || String(parseSheet(text).names) === String(names)) return text;
  return editLines(text, lines => { const at = section(lines, 'ターゲット'); return put(lines, at, names.flatMap(n => [`${'#'.repeat(at.deep + 1)} ${n}`, '', '- [ ] ', ''])); });
}
function addHeads(text, names) {
  const own = parseSheet(text).names, lacks = names.filter(n => !own.some(x => label(x) === label(n)));
  return lacks.length ? editLines(text, lines => { const at = section(lines, 'ターゲット'); return at && !at.listed && put(lines, at, [...trim(lines.slice(at.start, at.end)), ...lacks.flatMap(n => ['', `${'#'.repeat(at.deep + 1)} ${n}`, '', '- [ ] '])]); }) : text;
}
function addGoal(lines, at, goal) {
  const LISTED = /^(\s*)(?:[-*+]|\d+[.)])(?:\s|$)/, head = i => (at.listed ? sheetHead(lines[i], '', true) : lines[i].match(HEAD) && { text: lines[i].match(HEAD)[1] }), heads = [];
  for (let i = at.start; i < at.end; i++) if (!at.code(i) && head(i)) heads.push(i);
  const own = goal.group ? heads.find(i => label(headName(head(i).text)) === label(goal.group)) ?? at.start - 1 : at.start - 1, end = heads.find(i => i > own) ?? at.end;
  const first = lines.slice(own + 1, end).find((x, i) => !at.code(own + 1 + i) && LISTED.test(x)), row = `${at.listed ? first?.match(LISTED)[1] ?? `${at.pad}\t` : ''}- [ ] ${goal.text}`, empty = emptyRow(lines, at, own + 1, end, depth(row));
  if (empty >= 0) lines[empty] = row; else lines.splice(own + 1 + trim(lines.slice(own + 1, end)).length, 0, row);
}
function addGoals(text, goals, { heads: may = true, heading = '' } = {}) {
  return editLines(text, lines => {
    for (const goal of goals) {
      const at = section(lines, 'ターゲット', heading);
      if (!at) return null;
      if (!may || at.listed) { addGoal(lines, at, goal); continue; }
      const heads = []; for (let i = at.start; i < at.end; i++) if (!at.code(i) && HEAD.test(lines[i])) heads.push(i);
      const head = goal.group ? heads.find(i => label(headName(lines[i].match(HEAD)[1])) === label(goal.group)) : at.start - 1, row = `- [ ] ${goal.text}`;
      if (head === undefined) { lines = put(lines, at, [...trim(lines.slice(at.start, at.end)), '', `${'#'.repeat(at.deep + 1)} ${goal.group}`, '', row]); continue; }
      const end = heads.find(i => i > head) ?? at.end, empty = emptyRow(lines, at, head + 1, end);
      if (empty >= 0) { lines[empty] = row; continue; }
      const own = trim(lines.slice(head + 1, end));
      lines = [...lines.slice(0, head + 1), ...(own.length ? own : ['']), row, '', ...lines.slice(end)];
    }
    return lines;
  });
}
function toMake(date, has, opened = '') {
  const out = [], down = (...names) => { for (const n of names) out.push(...around(n).down); }, now = periods(date), next = String(Number(now.年) + 1);
  if (has(now.年)) down(now.年, now.四半期, now.月);
  // 1月1〜3日の週は前の年に、12月の終わりの週は次の年に入ることがある。その年のノートがなければ、画面と同じように第1週を使う
  const week = [now.週, `${now.年}-W01`].find(w => has(around(w).up[2]) && (w === now.週 || now.週.slice(0, 4) < now.年));
  if (week) { out.push(...around(week).up.slice(0, 2).reverse(), week); down(week); }
  if (date.slice(5, 7) === '12' && has(next)) down(next, `${next}-Q1`, `${next}-01`); // 来年の分は、週まで。日は、その週に入ってから
  if (/^\d{4}(-W\d{2})?$/.test(opened) && !past(opened, date) && has(around(opened).up[2] || opened)) down(opened); // 開いた年は四半期まで、開いた週は日まで
  return [...new Set(out)];
}
const above1 = name => (realDate(name) ? [periods(name).週, ...around(periods(name).週).up] : around(name).up);
const forget = (gone, name) => gone.filter(x => x !== name && !above1(x).includes(name));
function dayLine(sheet, date, name = date) {
  const own = sheet?.data.steps.flatMap(x => { const m = !x.link && x.items[0]?.match(/^(\d{1,2})月(\d{1,2})日(?:（.）)?\s*[：:]\s*(.+)$/); return x.link === date || x.link === name ? x.items : m && +m[1] === +date.slice(5, 7) && +m[2] === +date.slice(8) ? [m[3]] : []; });
  return (own || []).join('、').replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1');
}
function frameWord(at, text, sheets, nameOf = x => x) {
  if (!at) return '';
  const word = at.kind === '日' ? '今日' : 'シート', goal = x => !!x?.data.groups.length;
  if (hasBlock(String(text).replace(/^\s*(?:> ?)+/gm, ''), word)) return '';
  if (word === 'シート') { const year = around(at.name).up.at(-1) || at.name; return sheets.some(x => x.期間.startsWith(year) && (goal(x) || x.data.steps.some(y => y.items.length))) ? word : ''; }
  return Object.values(plan(sheets, at.name) || {}).some(goal) || dayLine(sheets.find(x => x.期間 === periods(at.name).週), at.name, nameOf(at.name)) ? word : '';
}
const PERIOD = /^\d{4}(-Q[1-4]|-(0[1-9]|1[0-2])|-W(0[1-9]|[1-4]\d|5[0-3]))?$/;
function problems(sheets, date, { year = true } = {}) {
  const out = [], told = new Set(), wrong = x => !PERIOD.test(x.期間) && x.data.block && x.data.missing.length < 3, // 前からある、似た見出しのノートには何も言わない
    now = periods(date), isYear = x => /^\d{4}$/.test(x.期間);
  for (const x of sheets) {
    const say = text => out.push({ sheet: x, text });
    if (x.unread) continue; // Obsidianがまだ読み終えていない
    if (x.error) { if (PERIOD.test(x.期間)) say('読めませんでした。開いて確かめてください'); continue; }
    if (wrong(x)) say('ノートの名前を、2027、2027-Q1、2027-01、2027-W02 のどれかと同じ形にしてください');
    if (!PERIOD.test(x.期間) || x.data.missing.length === 4) continue; // 期間のノートではないメモと、シートを使っていない昔のノート
    if (!told.has(x.期間) && sheets.some(y => y !== x && !y.error && y.期間 === x.期間)) {
      told.add(x.期間);
      say('同じ名前のノートが、別のフォルダーにもあります。どちらかを直してください');
    } else if (year && !x.own && !told.has('年') && !isYear(x) && !sheets.some(y => wrong(y) && y.期間.startsWith(now.年)) && [now.四半期, now.月, now.週].includes(x.期間) && x.期間.startsWith(now.年) && !sheets.some(y => y.期間 === now.年)) {
      told.add('年');
      say(`1年のノート「${now.年}」がありません`);
    }
    if (x.own || (x.their && !x.data.block)) continue;
    if (x.data.flat) say('ターゲットを分ける見出しは、「### 仕事」のように、「ターゲット」より # を1つ多くしてください');
    if (x.data.missing.length) say(`見出し${x.data.missing.map(k => `「${k}」`).join('')}が見つかりません`);
  }
  return out;
}
function past(name, date) {
  const now = periods(date), part = name.split('-')[1] || '';
  if (!PERIOD.test(name)) return name.slice(0, 4) < now.年;
  return name < now[!part ? '年' : part[0] === 'Q' ? '四半期' : part[0] === 'W' ? '週' : '月'];
}
function when(sheet, date) {
  const now = periods(date), text = sheet.期間, key = Object.keys(now).find(k => now[k] === text), [y, part = ''] = text.split('-');
  if (key) return { 年: '今年', 四半期: '今期', 月: '今月', 週: `今週 ${part}` }[key];
  const q = Number(part.slice(1));
  return part[0] === 'Q' ? `${y}年${q * 3 - 2}〜${q * 3}月` : part[0] === 'W' ? `${y}年 ${part}` : part ? `${y}年${Number(part)}月` : `${y}年`;
}
const chain = (all, group) => (all && group ? ['週', '月', '四半期', '年'].map(k => ({ sheet: all[k], text: all[k]?.data.groups.filter(g => label(g.name) === label(group)).flatMap(g => g.items.map(x => x.text)).join('、') })).filter(x => x.text) : []);
function progress(project, tasks, date) {
  const total = num(project.全体の量);
  if (!total || total < 0) return null;
  const monthly = project.量の期間 === '月';
  const mine = tasks.filter(t => t.project === project.id && isDone(t) &&
    (!monthly || day(t.完了日).slice(0, 7) === date.slice(0, 7)));
  // TaskNotesの画面で終えたタスクには「進んだ量」が入らない。空なら目安の量で数える
  const done = tidy((monthly ? 0 : num(project.始めた時の量) || 0) + mine.reduce((n, t) =>
    n + ((blank(t.進んだ量) ? amount(t.目安の量) : amount(t.進んだ量)) || 0), 0));
  return { done, total, percent: Math.max(0, Math.min(100, (done / total) * 100)) };
}
function clean(fm) {
  if (!blank(fm.自動で入れた量) && num(fm.進んだ量) === num(fm.自動で入れた量)) delete fm.進んだ量;
  delete fm.自動で入れた量;
  delete fm.前の状態;
}
function complete(fm, date) {
  if (isDone(fm) || fm.recurrence) return;
  clean(fm); // ここで完了し、TaskNotesで戻したときに残る控えを先に片づける
  if (!blank(fm.状態) && fm.状態 !== 'これから') fm.前の状態 = fm.状態;
  fm.状態 = '完了';
  fm.完了日 = date;
  if (blank(fm.進んだ量) && num(fm.目安の量) !== null) fm.進んだ量 = fm.自動で入れた量 = num(fm.目安の量);
}
function reopen(fm) {
  if (!isDone(fm)) return;
  fm.状態 = fm.前の状態 || 'これから';
  delete fm.完了日;
  clean(fm);
}
function weekStart(date) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return d.toISOString().slice(0, 10);
}
const doneThisWeek = (tasks, date) =>
  tasks.filter(t => isDone(t) && day(t.完了日) >= weekStart(date) && day(t.完了日) <= date);
function week(tasks, projects, date) {
  const done = doneThisWeek(tasks, date).filter(t => !t.plain), open = tasks.filter(t => !t.plain && !isDone(t) && !CLOSED.includes(projects[t.project]?.状態));
  const on = t => (day(t.今日) === date ? date : day(t.予定日)); // 今日のノートで選んだ仕事は、予定日がほかの日でも今日に数える
  return [0, 1, 2, 3, 4, 5, 6].map(n => plus(weekStart(date), n)).map(d => ({ date: d, done: done.filter(t => day(t.完了日) === d).length, left: open.filter(t => on(t) === d && !doneOn(t, d)).length }));
}
function parseNote(text) {
  const out = { steps: [], logs: [], first: '' };
  let key = '', deep = 0, fence = false;
  const words = v => v.replace(/!\[\[[^\]]*\]\]/g, '').replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, (_, name) => name.split('/').pop()).replace(/\*\*|~~|==/g, '').trim();
  for (const line of String(text).replace(/\r\n/g, '\n').replace(/^---\n[\s\S]*?\n---(\n|$)/, '').replace(/%%[\s\S]*?%%/g, '').split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
    if (fence) continue;
    const h = line.match(/^(#{1,6})\s+(.+?)\s*$/);
    if (h) { const name = label(h[2]); if (h[1].length <= deep || !key || name === '進め方' || name === '作業の記録') { key = name; deep = h[1].length; } continue; } // 上に「# 題」があっても、2つの項目は読む
    const step = key === '進め方' && line.match(/^\s*[-*+]\s+\[([ xX])\]\s+(\S.*)$/), log = key === '作業の記録' && line.match(/^\s*[-*+]\s+(?:\*\*|__)?(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?!\d)(?:\*\*|__)?\s*(\S.*)$/), date = log && [log[1], log[2].padStart(2, '0'), log[3].padStart(2, '0')].join('-');
    if (step) out.steps.push({ done: step[1] !== ' ', text: words(step[2]) });
    if (log && realDate(date)) out.logs.push({ date, text: words(log[4]) });
    if (!out.first && !/^\s*\|/.test(line)) out.first = words(line.replace(/^\s*(?:[-*+]|\d+[.)]|>)\s+(?:\[.\]\s*)?/, '')).replace(/^[-*_\s]+$/, '');
  }
  return out;
}
const lastLog = (note, date) => note.logs.reduce((a, b) => (b.date > date || a?.date >= b.date ? a : b), null);
function outline(project, tasks, date, note = parseNote('')) {
  const mine = tasks.filter(t => t.project === project.id), p = progress(project, tasks, date), steps = note.steps, at = t => (day(t.今日) === date ? date : day(t.予定日) || '9999');
  const done = mine.filter(isDone).sort((a, b) => day(b.完了日).localeCompare(day(a.完了日)) || a.name.localeCompare(b.name, 'ja')), timed = done.filter(t => num(t.かかった時間) > 0);
  const next = mine.filter(t => !isDone(t) && !doneOn(t, date)).sort((a, b) => at(a).localeCompare(at(b)) || clock(a, { [project.id]: project }) - clock(b, { [project.id]: project }) || a.name.localeCompare(b.name, 'ja'));
  // 全体の量がないプロジェクトは、本文の「進め方」のチェックで数える
  const ticked = steps.filter(x => x.done).length;
  const bar = p ? { name: project.量の名前 || '', unit: project.単位 || '', ...p } : steps.length ? { name: '進め方', unit: '', done: ticked, total: steps.length, percent: (ticked / steps.length) * 100 } : null;
  const end = day(project.期限), days = realDate(end) && project.状態 !== '完了' ? (Date.parse(end) - Date.parse(date)) / 864e5 : null;
  return { bar, next, done, timed: timed.length, minutes: timed.reduce((n, t) => n + num(t.かかった時間), 0), limit: days === null ? '' : days > 0 ? `期限まであと${days}日` : days ? `期限を${-days}日過ぎています` : '今日が期限' };
}
function due(task, projects, date) {
  const d = day(task.今日) === date ? date : day(task.予定日), at = clock(task, projects);
  if (!realDate(d)) return '';
  return [d === date ? '今日' : d === plus(date, 1) ? '明日' : nick(d), at === 9999 ? '' : `${Math.floor(at / 60)}:${String(at % 60).padStart(2, '0')}`].filter(Boolean).join(' ');
}
const inHours = n => [n >= 60 && `${Math.floor(n / 60)}時間`, n % 60 && `${Math.round(n % 60)}分`].filter(Boolean).join('');
function nameError(name, taken) {
  const n = String(name).trim(), same = v => v.normalize('NFC').toLowerCase();
  if (!n) return '名前を入れてください';
  if (/[\\/:*?"<>|#^[\]]|^\.|\.$/.test(n)) return '名前に \\ / : * ? " < > | # ^ [ ] と、最初と最後の . は使えません';
  if ([...n].length > 80 || new TextEncoder().encode(n).length > 240) return '名前が長すぎます。80字までにしてください'; // ファイル名は255バイトまで
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) return `「${n}」は、Windowsでファイルの名前に使えません`;
  return taken.some(x => same(x) === same(n)) ? `「${n}」は、もうあります` : '';
}
const WEEK = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];
const fill = (text, words, format) => text.replace(/\{\{\s*(date|title|time|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\s*(?::\s*(.+?)\s*)?\}\}/g, (all, word, f) => (WEEK.includes(word) ? (f ? format(f, WEEK.indexOf(word)) : all) : f && word === 'date' ? format(f) : words[word]));
function calc(text) {
  if (/[⁰¹²³⁴-⁹]/.test(String(text ?? ''))) return null; // 10² を102と読まない
  const src = String(text ?? '').normalize('NFKC').replace(/×/g, '*').replace(/÷/g, '/').replace(/[−–]/g, '-').replace(/,/g, '');
  const tokens = src.match(/\d+(?:\.\d+)?|[-+*/%()]/g) || [];
  if (!tokens.length || tokens.join('') !== src.replace(/\s+/g, '')) return null;
  let i = 0;
  const fail = () => { throw new Error('式'); };
  const atom = () => {
    let v;
    if (tokens[i] === '-') { i++; return -atom(); }
    if (tokens[i] === '(') { i++; v = sum(); if (tokens[i++] !== ')') fail(); }
    else { v = Number(tokens[i++]); if (!Number.isFinite(v)) fail(); }
    while (tokens[i] === '%') { i++; v /= 100; }
    return v;
  };
  const product = () => { let v = atom(); while (tokens[i] === '*' || tokens[i] === '/') v = tokens[i++] === '*' ? v * atom() : v / atom(); return v; };
  const sum = () => { let v = product(); while (tokens[i] === '+' || tokens[i] === '-') v = tokens[i++] === '+' ? v + product() : v - product(); return v; };
  try { const v = sum(); return i === tokens.length && Number.isFinite(v) ? v : null; } catch { return null; }
}
const PLANS = [1, 2, 3, 4]; // 4は、選ぶときに混ぜた案
const EPS = 1e-9;
function outlook(review) {
  const target = num(review.目標の数字), border = num(review.ボーダーの数字);
  const less = review.向き === '小さいほどよい';
  // 境目まであといくつか。0以下なら届いている
  const gap = (value, goal) => (value === null || goal === null ? null : less ? value - goal : goal - value);
  const met = (value, goal) => { const g = gap(value, goal); return g !== null && g <= EPS; };
  const plans = PLANS.filter(n => !blank(review[`案${n} 名前`])).map(n => {
    const at = key => review[`案${n} ${key}`];
    const value = calc(at('式'));
    return { n, name: String(at('名前')), value, gap: gap(value, target), reaches: met(value, target), formula: at('式'), note: at('説明'), first: at('最初の一歩'), drop: at('手放すこと'), need: at('うまくいく条件'), wild: at('ワイルドカード') === true };
  });
  const now = calc(review['このまま 式']);
  const all = [target, border, now, ...plans.map(p => p.value)].filter(v => v !== null);
  return { target, border, less, now, danger: now !== null && border !== null && !met(now, border), plans, max: Math.max(...all, 0) || 1, drawable: all.length > 0 && all.every(v => v >= 0) };
}
function near(value, unit = '', edges = []) {
  if (value === null) return '計算できません';
  const side = (a, b) => (Math.abs(a - b) <= EPS ? 0 : Math.sign(a - b));
  const whole = /^(人|件|本|社|問|回|点|冊|名|個)$/.test(unit);
  for (const step of [whole ? 1 : 0.5, 0.1, 0.01, 0.001]) {
    const v = Number((Math.round(value / step) * step).toFixed(3));
    if (edges.every(e => e === null || side(v, e) === side(value, e))) return `${Math.abs(v - value) <= EPS ? '' : '約'}${v}${unit}`;
  }
  return `${Number(value.toPrecision(12))}${unit}`;
}
function missedReview(map, date) {
  const last = String(map.最後に見直した月 || '').slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(last)) return '';
  const d = new Date(date.slice(0, 7) + '-01T00:00:00Z'); d.setUTCMonth(d.getUTCMonth() - 1);
  const before = d.toISOString().slice(0, 7);
  return last < before ? `${Number(before.slice(5))}月` : '';
}
function missedWeek(map, date) {
  const last = day(map.最後に週を締めた日);
  return realDate(last) && (Date.parse(date) - Date.parse(last)) / 864e5 > 7;
}
function readSchedule(text, heading) {
  const rows = [];
  let inside = false, level = 0, fence = false;
  text.split('\n').forEach((raw, line) => {
    if (/^\s*(```|~~~)/.test(raw)) { fence = !fence; return; }
    if (fence) return;
    const h = raw.match(/^(#+)\s+(.*?)\s*$/);
    if (h) {
      if (h[2] === heading) { inside = true; level = h[1].length; }
      else if (inside && h[1].length <= level) inside = false;
      return;
    }
    if (!inside) return;
    const m = raw.replace('\r', '').match(/^\s*[-*+] (?:\[(.)\] )?(\d{1,2})[:：](\d{2})(?:\s*[-–〜~]\s*(\d{1,2})[:：](\d{2}))?\s+(.*)$/);
    if (!m || +m[2] > 24 || +m[3] > 59) return;
    const start = +m[2] * 60 + +m[3], end = m[4] === undefined ? null : +m[4] * 60 + +m[5];
    const link = m[6].match(/\[\[([^\]|#]+)[^\]]*\]\]/); // 書きかけの [[ は読まない
    rows.push({ line, done: m[1] === 'x' || m[1] === 'X', box: m[1] === ' ' || m[1] === 'x' || m[1] === 'X', // [-] などの印には触らない
      start, minutes: end === null ? null : (end - start + 1440) % 1440, text: m[6].trim(), link: link ? link[1].trim() : '' });
  });
  return rows;
}
const PRACTICE = ['デイリータスクの選択', '障害コントラスト', '障害フィックス', '質問型アクション', '現実イメージング', '固定式ビジュアルリマインダー'];
function practiceKey(name) {
  const n = label(name).replace(/[*_`=]/g, '').replace(/^\d+\s*[.)、]\s*/, '').replace(/[\s:]+$/, '');
  return PRACTICE.find(k => k === n) || (n === 'デイリータスク選択' ? PRACTICE[0] : n === '固定型ビジュアルリマインダー' ? PRACTICE[5] : '');
}
function readPractice(text) {
  const out = Object.fromEntries(PRACTICE.map(k => [k, []])), rows = [], at = {};
  let key = '', deep = 0, fence = false, indent = null, top = null;
  text.split('\n').forEach((raw, line) => {
    const t = raw.replace('\r', '');
    if (/^\s*(```|~~~)/.test(t)) { fence = !fence; if (key) at[key].end = line; return; }
    if (fence) return;
    const h = t.match(/^(#+)\s+(.*?)\s*$/);
    if (h) {
      const found = practiceKey(h[2]);
      if (found) { key = found; indent = top = null; deep = h[1].length; at[key] ||= { start: line, end: line }; }
      else if (h[1].length <= deep) key = '';
      return;
    }
    if (!key || !t.trim() || /^\s*-{3,}\s*$/.test(t)) return;
    const m = t.match(/^\s*(?:[-*+]|\d+[.)])(?:\s+(?:\[(.)\](?!\()\s*)?(.*))?$/), body = (m ? m[2] || '' : t).trim();
    at[key].end = line;
    if (!body || /^Q[.．]/.test(body)) return; // 空の行と、ひな形の問い
    if (key !== PRACTICE[0]) return void out[key].push(body.replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, '$1'));
    if (!m || (m[1] !== undefined && !/[ xX]/.test(m[1]))) return; // やめた印（[-]）の行は選んでいない
    const depth = t.match(/^\s*/)[0].length;
    if (depth > (indent ??= depth)) { // 字下げした行は、上の仕事のメモ。上が「- 仕事」のような分類で、チェックがあれば仕事として読む
      if (!top?.bare || m[1] === undefined) return;
      top.group = true;
    }
    const link = body.match(/\[\[([^\]|#]+)[^\]]*\]\]/);
    const row = { line, done: m[1] === 'x' || m[1] === 'X', box: m[1] === ' ' || m[1] === 'x' || m[1] === 'X', bare: m[1] === undefined, start: null, minutes: null, text: body, link: link ? link[1].trim() : '' };
    if (depth <= indent) top = row;
    rows.push(row);
  });
  return { parts: out, rows: rows.filter(row => !row.group), at };
}
const hasSheet = text => { const { at } = readPractice(text || ''); return PRACTICE.slice(1).some(k => at[k]); };
function matchQuestions(items, lines, others = []) {
  const map = new Map(), rest = [], free = [], left = () => items.filter(i => !map.has(i.id));
  for (const x of lines) {
    const n = label(x), long = names => names.filter(k => k && n.includes(k)).reduce((a, b) => (b.length > a.length ? b : a), '');
    const mine = long(items.map(i => label(i.name))), other = long(others.map(label));
    if (!mine && !other) { free.push(x); continue; }
    const item = mine.length >= other.length && left().find(i => label(i.name) === mine);
    if (item) map.set(item.id, x); else if (mine.length < other.length) rest.push(x);
  }
  for (const x of free) {
    const hit = left().filter(i => {
      const m = String(i.time ?? '').match(/^(\d{1,2}):(\d{2})$/);
      return m && new RegExp(`(^|\\D)0?${+m[1]}(:${m[2]}|時${+m[2] ? `0?${+m[2]}分` : '(?!\\d|間)'})`).test(label(x));
    });
    if (hit.length === 1) map.set(hit[0].id, x); else rest.push(x);
  }
  return { map, rest };
}
function addQuestions(text, questions) {
  const at = readPractice(text).at.質問型アクション;
  if (!at || !questions.length) return text;
  const lines = text.split('\n'), head = lines.slice(0, at.end + 1), rest = lines.slice(at.end + 1);
  while (head.length > at.start + 1 && /^\s*[-*+]?\s*$/.test(head[head.length - 1])) head.pop();
  if (/^#|^\s*(```|~~~)/.test(head[head.length - 1])) head.push(lines[at.start].endsWith('\r') ? '\r' : '');
  const end = lines[at.start].endsWith('\r') ? '\r' : '';
  return [...head, ...questions.map(q => `- ${q}${end}`), ...rest].join('\n');
}
function tick(text, heading, wanted, done) {
  const lines = text.split('\n');
  for (const rows of [readSchedule(text, heading), readPractice(text).rows]) {
    if (done) for (const row of rows) if (row.bare && wanted(row)) lines[row.line] = lines[row.line].replace(/^(\s*(?:[-*+]|\d+[.)])\s+)/, '$1[x] '); // チェックのない行には付ける
    const mine = rows.filter(row => row.box && wanted(row));
    if (mine.length && mine.every(row => row.done) !== done) for (const row of mine) if (row.done !== done) lines[row.line] = lines[row.line].replace(/^(\s*(?:[-*+]|\d+[.)])\s+)\[.\]/, `$1[${done ? 'x' : ' '}]`);
  }
  return lines.join('\n');
}
function lineDone(rows, base) {
  const parts = [rows.filter(r => r.box && r.start !== null), rows.filter(r => r.box && r.start === null)].filter(x => x.length).map(x => x.every(r => r.done));
  return parts.every(x => x === parts[0]) ? parts[0] : typeof base === 'boolean' ? !base : true;
}
const sidesOf = rows => (rows.some(r => r.start === null) ? '選' : '') + (rows.some(r => r.start !== null) ? '予' : '');
function settled(rows, sides) {
  if (!sides) return rows;
  const old = r => sides.includes(r.start === null ? '選' : '予'), added = rows.filter(r => !old(r));
  return rows.some(old) && added.length && !added.every(r => r.done) ? rows.filter(old) : rows;
}
function winner(line, task, base) {
  if (line === task) return 'same';
  if (typeof base === 'boolean') return line !== base ? 'line' : 'task';
  return line ? 'line' : 'task'; // はじめて見る組み合わせ
}
function applySchedule(tasks, rows, date) {
  // 同じタスクが2行あれば、まだ終わっていない最初の行の時刻を使う。「デイリータスクの選択」の行は、選んだことだけを表す
  const byId = new Map(), picked = new Set(rows.map(row => row.task).filter(Boolean));
  for (const row of rows) if (row.task && row.start !== null && (!byId.has(row.task) || (byId.get(row.task).done && !row.done))) byId.set(row.task, row);
  return tasks.map(t => {
    const row = byId.get(t.id);
    if (!row) return picked.has(t.id) ? { ...t, 今日: date } : t;
    return { ...t, 今日: date, 時刻: `${Math.floor(row.start / 60)}:${String(row.start % 60).padStart(2, '0')}`, timeEstimate: row.minutes ?? t.timeEstimate };
  });
}
const DAYS = ['日', '月', '火', '水', '木', '金', '土'];
const nextDay = (date, n = 1) => new Date(Date.parse(date) + n * 864e5).toISOString().slice(0, 10);
const weekday = date => new Date(Date.parse(date)).getUTCDay();
const plain = v => (v && typeof v === 'object' ? Object.entries(v).map(([k, x]) => `${k}：${plain(x)}`).join('、') : String(v ?? ''));
const hours = v => { const m = plain(v).normalize('NFKC').trim().match(/^(\d+(?:\.\d+)?)\s*(?:時間|h)?$/i); return m ? Number(m[1]) : null; };
const perDayHours = v => { const n = hours(v); return n !== null && n <= 24 ? n : null; };
function readDays(v) {
  const on = [], bad = [];
  for (const raw of list(v).flatMap(x => plain(x).split(/[、,，・/\s]+/)).filter(Boolean)) {
    if (raw === '毎日') on.push(...DAYS); else if (raw === '平日') on.push(...DAYS.slice(1, 6));
    else { const d = raw.replace(/曜日?$/, ''); if (DAYS.includes(d)) on.push(d); else bad.push(raw); }
  }
  return { on, bad };
}
function hoursBetween(from, to, usual, busy = []) {
  const week = perDayHours(usual.平日の時間), rest = perDayHours(usual.休日の時間), off = list(usual.祝日).map(day);
  if (!realDate(from) || !realDate(to) || from > to || nextDay(from, 366) < to || week === null || rest === null) return null;
  let sum = 0;
  for (let d = from; d <= to; d = nextDay(d)) {
    const taken = busy.filter(b => b.date === d).reduce((n, b) => n + b.hours, 0);
    sum += Math.max(0, (weekday(d) % 6 === 0 || off.includes(d) ? rest : week) - taken);
  }
  return tidy(sum);
}
const workDays = (from, to, on) => { let n = 0; for (let d = from; d < to; d = nextDay(d)) if (!on.length || on.includes(DAYS[weekday(d)])) n++; return n; };
function finishDate(left, perDay, on, from, first) {
  if (!(perDay > 0) || !realDate(from) || !(left > 0)) return '';
  let d = from, started = false;
  for (let i = 0; i < 3660; i++, d = nextDay(d)) {
    if (on.length && !on.includes(DAYS[weekday(d)])) continue;
    left -= !started && first > 0 ? first : perDay;
    started = true;
    if (left <= EPS) return d;
  }
  return '';
}
const cells = row => plain(row).split(/[|｜]/).map(x => x.trim());
function readParts(rows, key, errors) {
  const parts = [];
  for (const row of list(rows)) {
    const [name, time, note] = cells(row), n = hours(time);
    if (!name || n === null) { errors.push(`「${key}」の「${plain(row)}」を、「名前｜15｜ひとこと」のように直してください。時間は数字で書きます`); continue; }
    const same = parts.find(p => p.name === name);
    if (same) { same.hours = tidy(same.hours + n); same.note = [same.note, note].filter(Boolean).join('。'); } else parts.push({ name, hours: n, note: note || '' });
  }
  return parts;
}
function replan(plan, usual, projects, tasks, today, usualName = 'いつもの1日') {
  const errors = [], from = day(plan.始まり), to = day(plan.納期);
  if (!realDate(from)) errors.push('「始まり」を 2027-01-15 の形で書いてください');
  if (!realDate(to)) errors.push('「納期」を 2027-01-29 の形で書いてください');
  if (realDate(from) && realDate(to) && (from > to || nextDay(from, 366) < to)) errors.push('「納期」は「始まり」から1年のあいだにしてください');
  if (!usual) errors.push(`「${usualName}」が見つかりません。プラグインの設定の「いつもの1日」を確かめてください`);
  else for (const key of ['平日の時間', '休日の時間']) if (perDayHours(usual[key]) === null) errors.push(`「${usualName}」の「${key}」を、1.5 のような0から24までの数字にしてください`);
  usual = usual || {};
  for (const x of list(usual.祝日)) if (!realDate(plain(x).trim())) errors.push(`「${usualName}」の祝日「${plain(x)}」を 2027-01-11 の形で書いてください`);
  // 「2027-01-17｜3｜家族と出かける」の形で書いた、仕事を入れられない時間
  const busy = list(plan.使えない時間).map(row => { const [date, time, why] = cells(row); return { date, hours: hours(time), why: why || '', row: plain(row) }; });
  for (const b of busy) {
    if (!realDate(b.date) || b.hours === null) errors.push(`「使えない時間」の「${b.row}」を、「2027-01-17｜3｜家族と出かける」のように直してください`);
    else if (realDate(from) && realDate(to) && (b.date < from || b.date > to)) errors.push(`「使えない時間」の「${b.row}」が、始まりから納期までの外にあります`);
  }
  for (const b of busy) { const all = realDate(b.date) ? hoursBetween(b.date, b.date, usual) : null; b.taken = all === null ? b.hours : Math.min(all, b.hours); }
  const free = hoursBetween(from, to, usual, busy.filter(b => b.hours !== null)), before = { parts: readParts(plan.今のまま, '今のまま', errors) }, after = { parts: readParts(plan.組み直し, '組み直し', errors) };
  if (!list(plan.今のまま).length) errors.push('「今のまま」に、入った仕事と、もともとの予定の時間を書いてください');
  // 直すところが残っているあいだは、合計と判定を出さない
  for (const x of [before, after]) {
    x.sum = errors.length || !x.parts.length ? null : tidy(x.parts.reduce((n, p) => n + p.hours, 0));
    x.spare = x.sum === null || free === null ? null : tidy(free - x.sum);
  }
  const pauses = list(plan.休むもの).map(row => pause(row, { projects, tasks, today, before, after, from, to }));
  const changes = [...after.parts.map(p => ({ ...p, was: before.parts.find(x => x.name === p.name)?.hours ?? null })),
    ...before.parts.filter(x => !after.parts.some(y => y.name === x.name)).map(x => ({ name: x.name, was: x.hours, hours: null, note: '', pause: pauses.find(p => p.name === x.name) }))];
  return { errors, free, busy, before, after, changes, pauses: pauses.filter(p => !changes.some(c => c.pause === p)) };
}
function pause(row, { projects, tasks, today, before, after, from, to }) {
  const [name, again, first] = cells(row), out = { name, again: '', warn: [] }, warn = x => { out.warn.push(x); return out; };
  if (!before.parts.some(p => p.name === name)) warn('休まなければかかった時間を、「今のまま」にも書いてください');
  if (!realDate(again || '')) return warn(`再開の日${again ? `「${again}」` : ''}を 2027-02-01 の形で書いてください`);
  out.again = again;
  if (realDate(to) && again <= to && !after.parts.some(p => p.name === name)) warn('再開の日が納期より前です。納期までに使う時間は、「組み直し」にも書いてください');
  const project = projects.find(x => x.name === name);
  if (!project) return warn('同じ名前のプロジェクトが見つからないので、終わる見込みは出せません');
  const state = progress(project, tasks, today);
  if (!state && !blank(project.全体の量)) return warn(`プロジェクト「${name}」の「全体の量」を、320 のような数字だけにしてください`);
  if (!state || project.量の期間 === '月') return out; // 全体の量がない仕事と、月ごとの仕事は、終わる日を出さない
  const left = state.total - state.done, per = amount(project['1日の量']), days = readDays(project.取り組む曜日), limit = day(project.期限);
  if (left <= EPS) { out.finished = true; return out; }
  if (!(per > 0)) return warn(`プロジェクト「${name}」に「1日の量」を書くと、終わる見込みが出ます`);
  if (days.bad.length) return warn(`プロジェクト「${name}」の「取り組む曜日」の「${days.bad.join('、')}」を、「月」「火」のように1つずつ書いてください`);
  if (!blank(project.期限) && !realDate(limit)) warn(`プロジェクト「${name}」の「期限」を 2027-03-28 の形で書いてください`);
  if (!blank(first) && amount(first) === null) warn(`最初の日の量「${first}」を、4 のような数字にしてください`);
  // 今日の分を終えていたら、明日から数える
  const next = tasks.some(t => t.project === project.id && isDone(t) && day(t.完了日) === today) ? nextDay(today) : today;
  const later = (a, b) => (a > b ? a : b), back = again >= next;
  if (back) { out.first = amount(first); out.unit = project.単位 || ''; out.was = finishDate(left, per, days.on, next); }
  // 休み始める日の前までは、いつもどおり進める
  const rest = left - (next < from ? workDays(next, from, days.on) * per : 0);
  out.now = rest <= EPS ? out.was : finishDate(rest, per, days.on, later(again, next), back ? out.first : null);
  out.early = rest <= EPS;
  if (out.now && realDate(limit)) { out.limit = limit; out.inTime = out.now <= limit; }
  return out;
}
const PRACTICE_SHEET = PRACTICE.slice(1).map(x => `## ${x}\n\n- \n`).join('\n'); // 別のノートに書く実践設定シート。今日の仕事は、予定の行と仕事のノートから読むので、選ぶ欄は入れない
const CHOICES = { own: '今の自分の形のまま', planner: 'Polaris Planner の形', off: '使わない' };
const FEATURES = [
  ['frame', '目標の枠', 'デイリーノートと計画のノートの上に、今年から今週までの目標を出します。ファイルには書きません'],
  ['practiceSheet', '実践設定シート', '障害コントラストや質問型アクションなどの欄を、別のノートに書きます。デイリーノートには入りません'],
  ['autoMake', 'ノートを先に作る', '目標を書いたときに、下の期間のノートをまとめて作ります。オフなら、開いたときに作ります'],
  ['autoCopy', '目標を下の期間へ写す', '年の目標を四半期へ、四半期の目標を月へと、空の欄に写します'],
  ['showProjects', 'プロジェクトの一覧', 'ホームに、進んでいる仕事の一覧を出します'],
  ['showMemos', '最近のメモ', 'ホームに、新しいメモを4件まで出します'],
];
function headsOf(text) {
  const out = [];
  eachLine(String(text), raw => { const m = raw.match(/^\s*(?:(?:[-*+]|\d+[.)])\s+)?(#{1,6})\s+(.+?)\s*$/), t = m && words(m[2].replace(/<%[\s\S]*?%>/g, '')); if (t) out.push({ raw: m[2], text: t, deep: m[1].length }); });
  return out;
}
const HM = '(?:(\\d{1,2})(?:[:：.]?([0-5]\\d))?\\s?([ap])m(?!\\w)|([0-2]?\\d)[:：.]([0-5]\\d)(?![\\d:：]|\\.\\d))';
const SLOT = new RegExp(`${HM}(?:\\s*(?:[-–—〜～~]|から)\\s*${HM}(?:まで)?)?`, 'i');
const SOFT = /^\s*(?:まで|より|から|以降|以内|ごろ|頃|過ぎ|前に|に(?!ん)|の(?!り)|は(?!が|み)|を|へ)/; // 「12/30 の」「16:59 までに」。時刻や日付が文の一部で、予定の始まりではない
const ALL = '*'; // 見出しの設定がこれなら、ノート全体から読む
const LATER = /^(?:(?:この)?先の(?:予定|こと)|今後(?:の(?:予定|こと))?|(?:明日|あした|翌日|明後日|あさって|来週|再来週|来月|来年|後日|いつか)(?:以降)?(?:の(?:予定|こと|タスク|用事|仕事)|[にへ](?:回|まわ|送|延ば|移)(?:した|す|った|る)(?:もの|こと|予定|タスク|仕事)?|(?:やる|する)(?:こと|もの)?)?|tomorrow(?:'s (?:plan|tasks|schedule))?|upcoming|later|someday|next (?:week|month))$/i;
const later = (text, date) => { const name = label(text).replace(/[*_`=~#]/g, '').replace(/^[^\p{L}\p{N}]+/u, '').replace(/\s*\([^()]*\)(?=\s*:?\s*$)/, '').replace(/[\s:]+$/, ''); return LATER.test(name) || otherDay(name.replace(/\s*の予定$/, ''), date); };
const wall = (h, m, ap, h24, m24) => (ap ? (+h % 12) * 60 + (+m || 0) + (/p/i.test(ap) ? 720 : 0) : +h24 * 60 + +m24);
const wallText = (n, ap) => (ap ? `${Math.floor(n / 60) % 12 || 12}:${String(n % 60).padStart(2, '0')} ${n % 1440 < 720 ? 'am' : 'pm'}` : `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`);
const LEAD = /^(?:#[^\s#]+\s+|\*\*|__|==|[\p{Extended_Pictographic}\uFE0F]+\s*)*/u; // 時刻の前に置く、タグ、飾り、絵文字
function readSlot(text) {
  const lead = text.match(LEAD)[0], m = text.slice(lead.length).match(new RegExp(`^${SLOT.source}`, 'i'));
  const slot = (x, over) => { const start = wall(...x.slice(1, 6)), end = x[6] || x[9] ? wall(...x.slice(6, 11)) : null; return start < 1800 ? { start, minutes: end === null ? null : (end - start + 2880) % 1440, clock: [wallText(start, x[3]), end === null ? '' : wallText(end, x[8])].filter(Boolean).join(' – '), ...over } : null; };
  if (m) { // head は、時刻で始まる行の印
    const rest = text.slice(lead.length + m[0].length), soft = SOFT.test(rest);
    if (/^[\s|｜:：、,*_=）)–—-]|^$/.test(rest) || soft || /[^\x00-\x7f]/.test(rest[0])) return slot(m, { rest: soft ? text : `${lead.replace(/\*\*|__|==/g, '')}${rest.replace(/^(?:\*\*|__|==)?[\s|｜:：、,–—-]*/, '')}`, soft, head: true });
  }
  const seen = text.replace(/\]\([^)]*\)|\[\[[^\]]*\]\]|`[^`]*`|https?:\S+/g, x => ' '.repeat(x.length)); // リンクの中の数字は見ない
  for (const x of seen.matchAll(new RegExp(`(?<![\\d:：.\\w/-])${SLOT.source}`, 'gi'))) {
    const range = x[6] || x[9], after = seen.slice(x.index + x[0].length);
    if (SOFT.test(after) || (!range && !x[3] && !/[:：]/.test(x[0])) || /\d[/月-]\d{1,2}日?(?:\s*[（(][^）)]*[）)])?\s*$/.test(seen.slice(0, x.index))) continue; // 「16:59 までに」「12/30 10:00」は、今日のその時刻ではない
    return slot(x, { rest: text, soft: !range, head: /^(?:午前|午後|[\s(（[*_])*$/.test(seen.slice(0, x.index)) });
  }
  return null;
}
function otherDay(text, date) {
  const planned = text.match(/(?:[⏳⌛🛫]\uFE0F?\s*|[[(](?:scheduled|start)\s*::\s*)(\d{4}-\d{2}-\d{2})/u);
  if (planned) return planned[1] > date;
  const t = text.slice(text.match(LEAD)[0].length);
  if (/^(?:明日|明後日|あさって|来週|来月|tomorrow)(?=[\s：:、]|\d)/i.test(t)) return true;
  const m = t.match(/^(?:(\d{4})[-/年](?=\d))?(\d{1,2})([-/月])(\d{1,2})日?(\s*[（(][日月火水木金土][^）)]*[）)])?(?=[\s：:〜～]|$|\d{1,2}[:：]\d)/);
  if (!m || (m[3] === '-' && !m[1]) || (!m[5] && SOFT.test(t.slice(m[0].length)))) return false; // 「2-3 ページ」は日付ではない
  const on = y => `${y}-${m[2].padStart(2, '0')}-${m[4].padStart(2, '0')}`, near = on(date.slice(0, 4)), at = m[1] ? on(m[1]) : realDate(near) && (Date.parse(date) - Date.parse(near)) / 864e5 > 180 ? on(+date.slice(0, 4) + 1) : near;
  if (!realDate(at) || at <= date) return false;
  // 「1/2 ページ目」「3/4 終わらせる」は割合。年、月、曜日、時刻がなく、日が10までなら、2週間のうちの日付だけを読む
  const sure = m[1] || m[3] === '月' || m[5] || +m[4] > 10 || /^(?:$|\s*(?:[〜～]|\d{1,2}[:：]\d))/.test(t.slice(m[0].length));
  return !!sure || ((Date.parse(at) - Date.parse(date)) / 864e5 <= 14 && !/^\s*(?:ページ|章|問|回|冊|本|枚|個|件|人|杯|時|分|割|終|進|済|くらい|ぐらい|ほど|だけ|of\b|pages?\b|done\b)/i.test(t.slice(m[0].length)));
}
const MARK = /^([\s>]*(?:[-*+]|\d+[.)])\s+)\[(.)\]/, unmark = raw => raw.replace(/\r$/, '').replace(MARK, '$1[ ]');
function eachLine(text, visit) {
  let fence = '', note = false, top = /^\uFEFF?---\s*$/.test(text.split('\n', 1)[0].replace('\r', ''));
  text.split('\n').forEach((line, i) => {
    const raw = line.replace(/\r$/, '');
    if (top) { if (i && /^---\s*$/.test(raw)) top = false; return; }
    const f = raw.match(/^[\s>]*(`{3,}|~{3,})/);
    if (fence) { if (f && f[1][0] === fence[0] && f[1].length >= fence.length) fence = ''; return; }
    if (f) { fence = f[1]; return; }
    const marks = (raw.match(/%%/g) || []).length;
    if (note || (marks && /^\s*%%/.test(raw))) { if (marks % 2) note = !note; return; }
    visit(raw, i, raw.match(/^(#{1,6})\s+(.*?)\s*$/));
  });
}
const headAbove = (lines, i) => { while (--i >= 0) if (/^\S/.test(lines[i]) && !/^(?:[-*+>]|\d+[.)])\s/.test(lines[i])) return lines[i].trim(); return ''; };
function readAgenda(text, heading, date, linked = () => null) {
  const out = [], count = new Map(), above = [], all = heading === ALL;
  const lines = text.split('\n');
  let inside = all, level = 0, far = 0, group = false, blankLine = true;
  for (const raw of text.split('\n')) { const k = unmark(raw); count.set(k, (count.get(k) || 0) + 1); }
  const nth = new Map(), at = text.split('\n').map(raw => { const k = unmark(raw), n = nth.get(k) || 0; nth.set(k, n + 1); return n; });
  eachLine(text, (raw, line, h) => {
    if (h) {
      const deep = h[1].length;
      above.length = 0; group = false; blankLine = true;
      if (!all && h[2] === heading) { inside = true; level = deep; far = 0; return; }
      if (!all && inside && deep <= level) inside = false;
      if (far && deep <= far) far = 0;
      if (inside && !far && later(h[2], date)) far = deep;
      return;
    }
    if (!inside) return;
    if (!raw.trim()) { blankLine = true; return; }
    const m = raw.match(/^([\s>]*)(?:[-*+]|\d+[.)])\s+(?:\[(.)\](?!\()\s*)?(.*)$/);
    if (!m) { // 「先の予定」のような1行は、下の行のまとまりの名前。区切りの線でも、まとまりが終わる
      if (/^\S/.test(raw) && !/^[|>]/.test(raw) && (blankLine || later(raw, date) || /^-{3,}$/.test(raw))) { group = later(raw, date); above.length = 0; }
      return void (blankLine = false);
    }
    blankLine = false;
    const mark = m[2], body = m[3].trim(), d = depth(m[1].replace(/>\s?/g, ''));
    while (above.length && above[above.length - 1].depth >= d) above.pop();
    const up = above[above.length - 1], read = readSlot(body), slot = mark === undefined && !read?.head ? null : read; // チェックのない行の、文の途中の時刻は読まない
    const row = { line, raw, n: at[line], of: count.get(unmark(raw)), head: headAbove(lines, line), depth: d, box: mark === ' ' || mark === 'x' || mark === 'X', done: mark === 'x' || mark === 'X', start: slot ? slot.start : null, minutes: slot ? slot.minutes : null, clock: slot ? slot.clock : '', text: slot ? slot.rest : body, later: !!far || group || !!up?.row.later || otherDay(body, date), kids: [], again: /🔁|[[(]repeat\s*::/u.test(body) };
    const to = mark === undefined && !slot && !up && body ? linked(body) : null;
    if (to) { row.bare = to.path; row.done = to.done; }
    const kept = body && !/^[-><]$/.test(mark || '') && (mark !== undefined || to || (slot && !(up && slot.soft)));
    above.push({ depth: d, row: kept && !to ? row : up?.row || { later: row.later } });
    if (!kept || !shorten(row.text)) return;
    const link = body.match(/\[\[([^\]|#]+)[^\]]*\]\]/);
    row.link = link ? link[1].trim() : '';
    // 時刻のない子の行は、上の行の中に出す。上がもう終わっていれば、残った仕事として別に出す
    if (slot === null && up?.row.kids && (!up.row.done || row.done)) up.row.kids.push(row); else out.push(row);
  });
  return out;
}
const headKey = v => label(v).replace(/[*_`=~]/g, '').replace(/\s*\([^)]*\)\s*$/, '').replace(/^[^\p{L}\p{N}]+/u, '').replace(/[\s:]+$/, '').toLowerCase();
function findHeading(text, wanted) {
  if (wanted === ALL) return ALL;
  const heads = []; eachLine(text, (raw, i, h) => { if (h) heads.push(h[2]); });
  return heads.find(x => x === wanted) ?? heads.find(x => headKey(x) && headKey(x) === headKey(wanted)) ?? '';
}
function pickHeading(text, wanted, date, linked) {
  const have = [...new Set(wanted.map(x => findHeading(text, x)).filter(Boolean))];
  return have.find(x => readAgenda(text, x, date).length) || (linked && have.find(x => readAgenda(text, x, date, linked).length)) || have[0] || '';
}
function words(text) {
  const link = '(?:!?\\[\\[[^\\]]*\\]\\]|\\[[^\\]]*\\]\\([^)]*\\))';
  return text.replace(/\[\s*(?:→|⇒)[^\]]*\]\([^)]*\)/g, '').replace(new RegExp(`\\s*(?:→|⇒)\\s*${link}(?:\\s*[、,]?\\s*${link})*\\s*$`, 'u'), '')
    .replace(/!\[\[[^\]]*\]\]/g, '').replace(/\[\[(?:[^\]|]+\|)?([^\]]+)\]\]/g, (_, name) => name.split('/').pop()).replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/[⏳⌛📅🛫➕✅❌]\uFE0F?\s*\d{4}-\d{2}-\d{2}|[🔺⏫🔼🔽⏬]\uFE0F?|🔁[^⏳📅🛫➕✅❌🔺⏫🔼🔽⏬🏁🆔⛔#]*|🏁\s*\w+|(?:🆔|⛔)\s*[\w,-]+/gu, '').replace(/[[(][a-zA-Z]\w*\s*::[^\])]*[\])]/g, '')
    .replace(/(^|[\s（(）)])#[\p{L}\p{N}_/-]+/gu, '$1').replace(/\s\^[\w-]+$/, '').replace(/\*\*|__|~~|==|`/g, '').replace(/（\s*）|\(\s*\)/g, '').replace(/\s+([（）、。：])/g, '$1').replace(/\s{2,}/g, ' ').trim();
}
const wide = s => [...s].reduce((n, c) => n + (/[\x00-\xff]/.test(c) ? 0.5 : 1), 0);
function shorten(text) {
  const full = words(text);
  if (wide(full) <= 24) return full;
  const OPEN = '（(「『[【', SHUT = '）)」』]】';
  let deep = 0, kept = '', cut = false, note = 0;
  for (const c of full) {
    if (OPEN.includes(c)) { deep++; if ('（('.includes(c) && !note) note = deep; }
    if (!deep && /[。！？]/.test(c)) { if (c !== '。') kept += c; cut = true; break; }
    if (!note) kept += c;
    if (SHUT.includes(c) && deep) { if (note === deep) note = 0; deep--; }
  }
  kept = (kept.trim() && !note ? kept : full).replace(/\s+([、。])/g, '$1').replace(/\s{2,}/g, ' ').trim();
  const head = kept.match(/^(.{4,}?)[：:]\s*\S/);
  return wide(kept) > 40 && head ? head[1].trim() : kept;
}
const remain = (x, kind, minute) => (!x || x.start === null ? '' : kind === 'いま' && x.minutes ? `あと${inHours(x.start + x.minutes - minute)}` : kind === 'つぎ' ? `${inHours(x.start - minute)}後` : '');
const tagsOf = text => [...text.replace(/\]\([^)]*\)|\[\[[^\]]*\]\]/g, '').matchAll(/(?:^|[\s（(）)])#([\p{L}\p{N}_/-]*[\p{L}_/-][\p{L}\p{N}_/-]*)/gu)].map(x => x[1]).filter(x => x !== 'task');
const TEMPLATES = {
  '08_テンプレート/年間.md': "```polaris-planner\nシート\n```\n\n## ターゲット\n\n### 仕事\n\n- [ ] \n\n### 勉強\n\n- [ ] \n\n### プライベート\n\n- [ ] \n\n## 重要度チェック\n\n\n## 具象イメージング\n\n\n## リバースプランニング\n\n- [[{{date:YYYY}}-Q4]]\n\t- 仕事：\n\t- 勉強：\n\t- プライベート：\n- [[{{date:YYYY}}-Q3]]\n\t- 仕事：\n\t- 勉強：\n\t- プライベート：\n- [[{{date:YYYY}}-Q2]]\n\t- 仕事：\n\t- 勉強：\n\t- プライベート：\n- [[{{date:YYYY}}-Q1]]\n\t- 仕事：\n\t- 勉強：\n\t- プライベート：\n",
  '08_テンプレート/四半期.md': "[[{{date:YYYY}}]]\n\n```polaris-planner\nシート\n```\n\n## ターゲット\n\n### 仕事\n\n- [ ] \n\n### 勉強\n\n- [ ] \n\n### プライベート\n\n- [ ] \n\n## 重要度チェック\n\n\n## 具象イメージング\n\n\n## リバースプランニング\n\n- \n",
  '08_テンプレート/月間.md': "[[{{date:YYYY-[Q]Q}}]] [[{{date:YYYY}}]]\n\n```polaris-planner\nシート\n```\n\n## ターゲット\n\n### 仕事\n\n- [ ] \n\n### 勉強\n\n- [ ] \n\n### プライベート\n\n- [ ] \n\n## 重要度チェック\n\n\n## 具象イメージング\n\n\n## リバースプランニング\n\n- \n",
  '08_テンプレート/週間.md': "[[{{thursday:YYYY-MM}}]] [[{{thursday:YYYY-[Q]Q}}]] [[{{thursday:YYYY}}]]\n\n```polaris-planner\nシート\n```\n\n## ターゲット\n\n### 仕事\n\n- [ ] \n\n### 勉強\n\n- [ ] \n\n### プライベート\n\n- [ ] \n\n## 重要度チェック\n\n\n## 具象イメージング\n\n\n## リバースプランニング\n\n- [[{{sunday:YYYY-MM-DD}}|{{sunday:M月D日}}（日）]]：\n- [[{{saturday:YYYY-MM-DD}}|{{saturday:M月D日}}（土）]]：\n- [[{{friday:YYYY-MM-DD}}|{{friday:M月D日}}（金）]]：\n- [[{{thursday:YYYY-MM-DD}}|{{thursday:M月D日}}（木）]]：\n- [[{{wednesday:YYYY-MM-DD}}|{{wednesday:M月D日}}（水）]]：\n- [[{{tuesday:YYYY-MM-DD}}|{{tuesday:M月D日}}（火）]]：\n- [[{{monday:YYYY-MM-DD}}|{{monday:M月D日}}（月）]]：\n\n## デイリータスク\n\n- \n",
  '08_テンプレート/デイリーノート.md': "[[{{date:GGGG-[W]WW}}]]\n\n## 頭の中を書き出す\n\n- \n\n## 今日の予定\n\n- [ ] \n\n## 今日の記録\n\n- \n\n## 夜のひとこと\n\n- \n",
  '08_テンプレート/プロジェクト.md': "---\nカテゴリー:\n状態: 進行中\n並び:\nひとこと:\n期限:\n全体の量:\n単位:\n量の名前:\n時刻:\n場所:\n---\n\n```polaris-planner\nプロジェクト\n```\n\n## 何のため\n\n%% なぜやるのか。1年のシートのどの目標につながるか %%\n\n## 終わったと言える状態\n\n%% 何がどうなったら終わりか。1行に1つ %%\n\n- [ ] \n\n## 進め方\n\n%% 大きな区切りを4〜7個、日付の順に。例：1月9日　1本目の動画を公開する %%\n\n- [ ] \n\n## 決めたこと\n\n%% 日付　決めたこと。理由 %%\n\n- \n\n## 資料とメモ\n\n%% ノートへのリンクと、何が書いてあるか %%\n\n- \n\n## 作業の記録\n\n%% 新しいものを上に。例：2027-01-09　本人の話　したこと。次にすること %%\n\n- \n\n## つまずいたこと\n\n%% 何で止まったか。次はどうするか %%\n\n- \n",
};
const OLD_DAILY = "[[{{date:GGGG-[W]WW}}]]\n\n```polaris-planner\n今日\n```\n\n## 頭の中を書き出す\n\n- \n\n## 実践設定シート\n\n### デイリータスクの選択\n\n- [ ] \n\n### 障害コントラスト\n\n- \n\n### 障害フィックス\n\n- \n\n### 質問型アクション\n\n```polaris-planner\n実践設定\n```\n\n- \n\n### 現実イメージング\n\n- \n\n### 固定式ビジュアルリマインダー\n\n- \n\n## 今日の予定\n\n- [ ] \n\n## 今日の記録\n\n- \n\n## 夜のひとこと\n\n- \n";
const oldWay = (settings, kind) => (settings.setup ? Array.isArray(settings.asBefore) && settings.asBefore.includes(kind) : true);
const builtIn = (path, settings) => (path === DEFAULTS.dailyTemplate && oldWay(settings, '日') && (!settings.setup || settings.practiceSheet) ? OLD_DAILY : TEMPLATES[path] ?? null);
const PLACES = {
  年: ['yearly', 'YYYY/YYYY', '年間', 'YYYY'], 四半期: ['quarterly', 'YYYY/[01_四半期]/YYYY-[Q]Q', '四半期', 'YYYY-[Q]Q'], 月: ['monthly', 'YYYY/[02_月]/YYYY-MM', '月間', 'YYYY-MM'],
  週: ['weekly', 'GGGG/[03_週]/GGGG-[W]WW', '週間', 'gggg-[W]ww'], 日: ['daily', DEFAULTS.dailyFormat, 'デイリーノート', 'YYYY-MM-DD'],
};

const core = { CHOICES, DEFAULTS, KINDS, PLACES, TEMPLATES, above, addGoals, addHeads, applySchedule, around, builtIn, byKind, chain, clockText, complete, dayLine, fill, fillSteps, firstDay, firstForm, firstSettings, frameWord, hasBlock, inherit, isNewcomer, isPlan, isPlannerNote, kindOf, lineDone, matchQuestions, monday, nameError, namesAround, noTargets, oldWay, parseSheet, past, periods, pickHeading, pickToday, plan, plus, problems, question, readPractice, readSchedule, realDate, reopen, settled, sidesOf, span, tick, visible, winner }
export { core, clock, title, label, day, num, blank, usual, isDone }
