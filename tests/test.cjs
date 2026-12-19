const path = require('path');
const { chromium } = require('playwright-core');

const EXE = process.env.CHROME || '/root/.cache/ms-playwright/chromium-1255/chrome-linux-arm64/chrome';
const URL = 'file://' + path.resolve(__dirname, '..', 'dist', 'trial.html');
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);

(async () => {
  const browser = await chromium.launch({ executablePath: EXE, args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  page.on('console', (m) => { if (m.type() === 'error') errors.push('console: ' + m.text()); });
  await page.goto(URL);
  await page.waitForFunction(() => window.__pl && window.__pl.ready(), null, { timeout: 20000 });
  await page.evaluate(() => window.__pl.pause(true));
  await page.waitForTimeout(150);

  const snap = () => page.evaluate(() => ({ table: window.__pl.table(), pos: window.__pl.pos(), n: window.__pl.count(), params: window.__pl.params() }));
  const s0 = await snap();
  const fails = [];
  const check = (name, ok, extra) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (extra ? ' :: ' + extra : '')); if (!ok) fails.push(name); };

  check('初始 320 粒子 / 20 类 / 400 格力表', s0.n === 320 && s0.table.length === 400, `n=${s0.n}`);

  // 随机分布：只动粒子
  await page.locator('#randPos').click();
  await page.waitForTimeout(80);
  const s1 = await snap();
  check('随机分布：力表不变', eq(s1.table, s0.table));
  check('随机分布：粒子位置改变', !eq(s1.pos, s0.pos) && s1.n === s0.n);
  check('随机分布：提示文案', (await page.locator('#toast').textContent()).includes('粒子分布已重随机'));

  // 随机力表：只动力表
  await page.locator('#randTable').click();
  await page.waitForTimeout(80);
  const s2 = await snap();
  check('随机力表：粒子位置不变', eq(s2.pos, s1.pos));
  check('随机力表：力表改变', !eq(s2.table, s1.table));
  check('随机力表：提示文案', (await page.locator('#toast').textContent()).includes('力表已重随机'));

  // 模板：只改力表
  await page.locator('#templates button[data-tpl="0"]').click();
  await page.waitForTimeout(80);
  const s3 = await snap();
  check('追逃模板：粒子位置不变', eq(s3.pos, s2.pos));
  check('追逃模板：力表符合追逃规则', s3.table[1 * 20 + 0] === 1 && s3.table[0 * 20 + 1] === -1 && s3.table[0] === 0.5, `T[1][0]=${s3.table[20]} T[0][1]=${s3.table[1]}`);
  check('模板按钮高亮', await page.locator('#templates button[data-tpl="0"]').evaluate((el) => el.classList.contains('on')));

  // 编辑单格
  await page.locator('#strip button').nth(1).click();
  const beforeCell = await page.locator('#grid .sym').nth(0).textContent();
  await page.locator('#grid button').nth(0).click();
  const afterCell = await page.locator('#grid .sym').nth(0).textContent();
  const s4 = await snap();
  check('点格子循环改力', beforeCell !== afterCell, `${beforeCell} -> ${afterCell}`);
  check('改格子只改一格', s4.table.filter((v, i) => v !== s3.table[i]).length === 1);
  check('改动后模板高亮取消', !(await page.locator('#templates button[data-tpl="0"]').evaluate((el) => el.classList.contains('on'))));

  // 参数页
  await page.locator('.tabs button[data-tab="params"]').click();
  check('切到参数页', await page.locator('#tab-params').evaluate((el) => el.classList.contains('on')));
  await page.evaluate(() => {
    const el = document.querySelector('#sliders input[aria-label="粒子数量"]');
    el.value = '800'; el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(120);
  const s5 = await snap();
  check('粒子数量滑到 800', s5.n === 800 && (await page.locator('#hudCount').textContent()) === '800', `n=${s5.n}`);
  check('增加数量不动原有粒子', eq(s5.pos.slice(0, 320), s4.pos.slice(0, 320)));
  check('增加数量不动力表', eq(s5.table, s4.table));

  await page.evaluate(() => {
    const el = document.querySelector('#sliders input[aria-label="作用半径"]');
    el.value = '100'; el.dispatchEvent(new Event('input', { bubbles: true }));
    const k = document.querySelector('#sliders input[aria-label="力度"]');
    k.value = '500'; k.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const s6 = await snap();
  check('参数立即写入核心', s6.params.rMax === 100 && s6.params.k === 500);
  await page.locator('#boundary button[data-b="1"]').click();
  check('边界切换为反弹', (await snap()).params.boundary === 1);

  await page.locator('#resetParams').click();
  await page.waitForTimeout(100);
  const s7 = await snap();
  check('恢复默认参数', s7.params.rMax === 66 && s7.params.k === 300 && s7.params.boundary === 0 && s7.n === 320, `n=${s7.n}`);
  check('恢复参数不动力表', eq(s7.table, s4.table));

  // 运行 + 性能
  await page.evaluate(() => window.__pl.pause(false));
  const fps1 = await page.evaluate(() => new Promise((res) => {
    let c = 0; const t0 = performance.now();
    function f(t) { c++; if (t - t0 < 2000) requestAnimationFrame(f); else res(c / ((t - t0) / 1000)); }
    requestAnimationFrame(f);
  }));
  const s8 = await snap();
  check('运行后粒子会动', !eq(s8.pos, s7.pos));
  check('默认 320 粒子帧率 > 25', fps1 > 25, `fps=${fps1.toFixed(1)}`);

  // 高负载 2400
  await page.evaluate(() => {
    const el = document.querySelector('#sliders input[aria-label="粒子数量"]');
    el.value = '2400'; el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(600);
  const fps2 = await page.evaluate(() => new Promise((res) => {
    let c = 0; const t0 = performance.now();
    function f(t) { c++; if (t - t0 < 2000) requestAnimationFrame(f); else res(c / ((t - t0) / 1000)); }
    requestAnimationFrame(f);
  }));
  check('2400 粒子帧率 > 20', fps2 > 20, `fps=${fps2.toFixed(1)}`);

  // 截图
  await page.locator('.tabs button[data-tab="table"]').click();
  await page.evaluate(() => {
    const el = document.querySelector('#sliders input[aria-label="粒子数量"]');
    el.value = '320'; el.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: 'shots/table.png' });
  await page.locator('.tabs button[data-tab="params"]').click();
  await page.waitForTimeout(200);
  await page.screenshot({ path: 'shots/params.png' });

  check('无 JS 报错', errors.length === 0, errors.join(' | '));
  await browser.close();
  console.log(fails.length ? `\n${fails.length} FAILED` : '\nALL PASS');
  process.exit(fails.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
