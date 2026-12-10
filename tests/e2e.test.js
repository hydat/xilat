/*
 * Chạy giao diện thật trên Chrome headless, điều khiển qua DevTools protocol.
 * Đặt CHROME_PATH nếu Chrome không nằm ở vị trí mặc định; không có Chrome thì bỏ qua.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { pathToFileURL } = require('node:url');

const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const PAGE = pathToFileURL(path.join(__dirname, '..', 'index.html')).href;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function until(check, label, timeout = 15000) {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    if (await check()) return;
    await sleep(100);
  }
  throw new Error('Quá thời gian chờ: ' + label);
}

test('giao diện', { skip: !fs.existsSync(CHROME) && 'không tìm thấy Chrome', timeout: 120000 }, async (t) => {
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'xilat-e2e-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--disable-gpu', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    // Headless không phân giải được địa chỉ mDNS; xem ghi chú trong báo cáo
    '--disable-features=WebRtcHideLocalIpsWithMdns',
    'about:blank',
  ], { stdio: 'ignore' });
  const errors = [];
  t.after(async () => {
    const exited = new Promise((r) => chrome.once('exit', r));
    chrome.kill();
    await exited;
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 });
  });

  const portFile = path.join(profile, 'DevToolsActivePort');
  await until(() => fs.existsSync(portFile) && fs.readFileSync(portFile, 'utf8').includes('\n'), 'Chrome khởi động');
  const port = fs.readFileSync(portFile, 'utf8').split('\n')[0];
  const sockets = [];
  t.after(() => sockets.forEach((ws) => ws.close()));

  async function openTab() {
    const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: 'PUT' })).json();
    const ws = new WebSocket(target.webSocketDebuggerUrl);
    sockets.push(ws);
    await new Promise((r) => { ws.onopen = r; });
    let seq = 0;
    const waiting = {};
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data);
      if (m.id) waiting[m.id](m);
      if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description);
    };
    const send = (method, params = {}) => new Promise((r) => {
      waiting[++seq] = r;
      ws.send(JSON.stringify({ id: seq, method, params }));
    });
    const run = async (expression) => {
      const res = await send('Runtime.evaluate', { expression, returnByValue: true });
      return res.result.result?.value;
    };
    await send('Runtime.enable');
    await send('Page.navigate', { url: PAGE });
    await until(() => run('document.readyState === "complete" && !!window.XiLatRoom'), 'tải trang');
    const el = (id) => `document.getElementById('${id}')`;
    return {
      run,
      click: (id) => run(`${el(id)}.click()`),
      text: (id) => run(`${el(id)}.textContent.replace(/\\s+/g, ' ').trim()`),
      visible: (id) => run(`${el(id)}.offsetParent !== null`),
      disabled: (id) => run(`${el(id)}.disabled`),
      value: (id) => run(`${el(id)}.value`),
      type: (id, v) => run(`(() => { const e = ${el(id)}; e.focus(); e.value = ${JSON.stringify(v)}; e.dispatchEvent(new Event('input')); })()`),
      count: (selector) => run(`document.querySelectorAll('${selector}').length`),
      // Bộ bài không xáo: K♣, Q♣, J♣... để kết quả luôn giống nhau
      stackDeck: () => run('window.XiLat.shuffle = (d) => d; window.confirm = () => true;'),
    };
  }

  await t.test('chơi với máy: kiểm tra tiền cược và chơi hết một ván', async () => {
    const p = await openTab();
    await p.stackDeck();
    await p.click('btn-vs-machine');
    await p.type('bet-input', '1001');
    assert.equal(await p.disabled('btn-deal'), true);
    await p.type('bet-input', '25');
    assert.equal(await p.disabled('btn-deal'), false);
    await p.click('btn-deal');
    await until(() => p.visible('action-panel'), 'tới lượt');
    assert.match(await p.text('timer'), /\d+s/);
    await p.click('btn-stand');
    await until(() => p.visible('next-panel'), 'hết ván');
    assert.match(await p.text('you-row'), /Cược: 25 .*20 điểm Hoà/);
  });

  const host = await openTab();
  const an = await openTab();
  const binh = await openTab();
  await host.stackDeck();
  await host.click('btn-vs-people');
  await host.type('m-name', 'Cái');
  await host.click('m-btn-create');

  async function connect(guest, name) {
    await host.click('m-btn-invite');
    await until(async () => (await host.value('m-invite')).length > 0, 'mã mời');
    const invite = await host.value('m-invite');
    await guest.click('btn-vs-people');
    await guest.click('m-btn-join');
    await guest.type('m-offer', invite);
    await guest.type('m-name', name);
    await guest.click('m-btn-answer');
    await until(async () => (await guest.value('m-reply')).length > 0, 'mã trả lời');
    await host.type('m-answer', await guest.value('m-reply'));
    await host.click('m-btn-accept');
    await until(() => guest.visible('m-room'), name + ' vào phòng');
  }

  await t.test('vào phòng bắt buộc điền tên', async () => {
    const p = await openTab();
    await p.click('btn-vs-people');
    await p.click('m-btn-join');
    await p.click('m-btn-answer');
    assert.match(await p.text('m-join-error'), /điền tên/);
  });

  await t.test('hai khách kết nối được, tên chứa HTML không bị chạy', async () => {
    await connect(an, '<img src=x>');
    await connect(binh, 'Bình');
    assert.equal(await host.count('#multi img'), 0);
    assert.equal(await an.text('m-btn-menu'), 'Rời phòng');
  });

  await t.test('chia bài sau khi tất cả sẵn sàng; giấu bài; không mời ra giữa ván', async () => {
    assert.equal(await host.disabled('m-btn-deal'), true);
    await an.click('m-btn-ready');
    await until(async () => (await host.text('m-ready-count')).includes('1/2'), '1/2');
    assert.equal(await host.disabled('m-btn-deal'), true);
    await binh.click('m-btn-ready');
    await until(async () => !(await host.disabled('m-btn-deal')), 'đủ sẵn sàng');
    await host.click('m-btn-deal');
    await until(() => an.visible('m-actions'), 'lượt khách 1');
    assert.equal(await binh.count('#multi .card.back'), 4);
    assert.equal(await host.count('#multi button.kick'), 0);
  });

  await t.test('hết 10 giây thì tự dằn, rồi chơi hết ván, các máy thấy giống nhau', async () => {
    const started = Date.now();
    await until(() => binh.visible('m-actions'), 'tự chuyển lượt', 14000);
    assert.ok(Date.now() - started > 7000, 'không được chuyển lượt quá sớm');
    await binh.click('m-btn-stand');
    await until(() => host.visible('m-actions'), 'lượt nhà cái');
    await host.click('m-btn-stand');
    const results = (p) => p.run(`[...document.querySelectorAll('#multi .score, #multi .result')].map((e) => e.textContent).join('|')`);
    await until(async () => (await an.text('m-message')).includes('Hết ván'), 'hết ván');
    await until(async () => (await binh.text('m-message')).includes('Hết ván'), 'hết ván');
    assert.equal(await results(an), await results(host));
    assert.equal(await results(binh), await results(host));
    assert.match(await host.text('m-dealer-row'), /Tiền: -100/);
  });

  await t.test('người bị mời ra về trang chủ', async () => {
    await host.run(`[...document.querySelectorAll('#multi button.kick')].pop().click()`);
    await until(() => binh.visible('home'), 'về trang chủ');
    await until(async () => (await binh.text('home-note')).includes('mời ra'), 'thông báo');
    await until(async () => (await binh.text('home-note')) === '', 'thông báo tự ẩn', 8000);
  });

  await t.test('rời phòng có hỏi xác nhận; đồng ý thì chủ phòng xoá chỗ', async () => {
    // Popup thật sẽ chặn Chrome headless nên phải giả lập câu trả lời
    await an.run('window.confirm = () => false');
    await an.click('m-btn-menu');
    await sleep(600);
    assert.equal(await an.visible('m-room'), true, 'bấm Huỷ thì ở lại');
    assert.equal(await host.count('#m-guest-row .seat'), 1);

    await an.run('window.confirm = () => true');
    await an.click('m-btn-menu');
    await until(() => an.visible('home'), 'về trang chủ');
    await until(async () => (await host.count('#m-guest-row .seat')) === 0, 'xoá chỗ');
  });

  assert.deepEqual(errors, [], 'không có lỗi JavaScript trên trang');
});
