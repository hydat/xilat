/*
 * ui.js — điều phối ván chơi và vẽ giao diện.
 * Luật nằm ở game.js, bot nằm ở bot.js.
 */
(function () {
  const G = window.XiLat;
  const Bot = window.XiLatBot;
  const { cardHTML, scoreLabel, money } = window.XiLatView;

  const START_CHIPS = 0; // số dư là tiền ăn (+) hoặc thua (-)
  const BET_OPTIONS = [10, 20, 50, 100];
  const BOT_DELAY = 900;

  const players = [
    { id: 'dealer', name: 'Nhà cái', dealer: true },
    { id: 'you', name: 'Bạn', human: true },
  ];
  const dealer = players[0];
  const you = players[1];
  const bots = []; // chế độ 1 vs 1: chỉ có bạn và nhà cái

  let deck = [];
  let selectedBet = 50;
  let dealerNet = 0; // nhà cái đang lời (+) hay lỗ (-)
  let activeId = null;
  let humanResolve = null;
  let turnTimer = null;

  players.forEach((p) => resetHand(p));
  [you, ...bots].forEach((p) => { p.chips = START_CHIPS; });

  const $ = (id) => document.getElementById(id);
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  function resetHand(p) {
    p.hand = [];
    p.revealed = false;
    p.result = null;
    p.bet = 0;
  }

  // ---------- Vẽ ----------
  function seatHTML(p) {
    const faceUp = p.human || p.revealed;
    const cls = ['seat'];
    if (activeId === p.id) cls.push('active');
    if (p.result) cls.push(p.result.kind);
    const sub = p.dealer
      ? `Tiền: ${money(dealerNet)}`
      : `Tiền: ${money(p.chips)}${p.bet ? ' · Cược: ' + p.bet : ''}`;
    const showScore = faceUp && p.hand.length;
    return `
      <div class="${cls.join(' ')}">
        <div class="name">${p.name}</div>
        <div class="sub">${sub}</div>
        <div class="hand">${p.hand.map((c) => cardHTML(c, faceUp)).join('')}</div>
        <div class="score">${showScore ? scoreLabel(p.hand) : (p.hand.length ? p.hand.length + ' lá' : '')}</div>
        <div class="result">${p.result ? p.result.text : ''}</div>
      </div>`;
  }

  function render() {
    $('dealer-row').innerHTML = seatHTML(dealer);
    $('you-row').innerHTML = seatHTML(you);
  }

  function say(text) { $('message').textContent = text; }

  function showPanel(name) {
    for (const id of ['bet-panel', 'action-panel', 'next-panel'])
      $(id).classList.toggle('hidden', id !== name);
    // Chỉ cho về menu khi không đang giữa ván
    $('btn-menu').disabled = name !== 'bet-panel' && name !== 'next-panel';
  }

  function renderBetOptions() {
    $('bet-input').value = selectedBet;
    $('bet-error').textContent = '';
    $('btn-deal').disabled = false;
    $('bet-options').innerHTML = BET_OPTIONS.map((b) =>
      `<button class="chip${b === selectedBet ? ' selected' : ''}" data-bet="${b}">${b}</button>`
    ).join('');
  }

  // ---------- Diễn biến ván ----------
  function draw(p) {
    p.hand.push(deck.pop());
    render();
  }

  async function dealCards() {
    for (let i = 0; i < 2; i++) {
      for (const p of [you, ...bots, dealer]) {
        draw(p);
        await sleep(180);
      }
    }
  }

  function humanTurn() {
    return new Promise((resolve) => {
      humanResolve = resolve;
      refreshActions();
    });
  }

  function refreshActions() {
    $('btn-hit').disabled = G.isFinished(you.hand);
    $('btn-stand').disabled = !G.canStand(you.hand, false);
    startCountdown();
  }

  function stopCountdown() {
    clearInterval(turnTimer);
    $('timer').textContent = '';
  }

  // Đếm lại từ đầu mỗi lần tới lượt hoặc vừa rút thêm
  function startCountdown() {
    stopCountdown();
    const end = Date.now() + G.TURN_SECONDS * 1000;
    const tick = () => {
      const seconds = Math.ceil((end - Date.now()) / 1000);
      if (seconds > 0) { $('timer').textContent = `⏱ ${seconds}s`; return; }
      stopCountdown();
      onHumanAction(G.autoAction(you.hand, false));
    };
    tick();
    turnTimer = setInterval(tick, 200);
  }

  function finishHumanTurn() {
    stopCountdown();
    const resolve = humanResolve;
    humanResolve = null;
    resolve();
  }

  async function onHumanAction(action) {
    if (!humanResolve) return;
    if (action === 'hit') {
      draw(you);
      if (you.hand.length >= 5) { finishHumanTurn(); return; }
      refreshActions();
      if (G.isFinished(you.hand)) say('Bạn đã quắc. Bấm Dằn để kết thúc lượt.');
    } else if (action === 'stand' && G.canStand(you.hand, false)) {
      finishHumanTurn();
    }
  }

  async function botTurn(p) {
    activeId = p.id;
    render();
    while (true) {
      await sleep(BOT_DELAY);
      if (G.isFinished(p.hand)) break;
      if (Bot.decide(p.hand, !!p.dealer) === 'stand') {
        say(`${p.name} dằn`);
        break;
      }
      say(`${p.name} rút thêm bài`);
      draw(p);
    }
    await sleep(300);
  }

  function settle(reason) {
    activeId = null;
    for (const p of [dealer, ...bots, you]) p.revealed = true;

    for (const p of [you, ...bots]) {
      const r = G.compare(p.hand, dealer.hand);
      let delta = 0;
      if (r.result === 'win') delta = p.bet * r.mult;
      if (r.result === 'lose') delta = -p.bet * r.mult;
      p.chips += delta;
      dealerNet -= delta;
      p.result = {
        kind: r.result === 'draw' ? 'draw' : r.result,
        text: r.result === 'win' ? `Thắng +${delta}` : r.result === 'lose' ? `Thua ${delta}` : 'Hoà',
      };
    }
    render();

    const d = you.result;
    const outcome = d.kind === 'win' ? 'Bạn thắng!' : d.kind === 'lose' ? 'Bạn thua.' : 'Bạn hoà nhà cái.';
    say([reason, outcome].filter(Boolean).join(' '));
    showPanel('next-panel');
  }

  async function playRound() {
    showPanel(null);
    for (const p of players) resetHand(p);
    for (const b of bots) {
      const options = [10, 20, 50];
      b.bet = options[Math.floor(Math.random() * options.length)];
    }
    you.bet = selectedBet;

    if (deck.length < 20) deck = G.shuffle(G.newDeck());
    render();
    say('Đang chia bài...');
    await dealCards();
    await sleep(300);

    // Nhà cái có xì dách / xì bàn: lật bài ngay
    if (G.isInstantWin(dealer.hand)) {
      settle(`Nhà cái có ${G.classify(dealer.hand).name}, lật bài ngay, không ai được rút thêm.`);
      return;
    }

    // Người chơi có bài đặc biệt thì lật ngay
    for (const p of [you, ...bots]) {
      if (G.isInstantWin(p.hand)) {
        p.revealed = true;
        say(`${p.name} có ${G.classify(p.hand).name}!`);
        await sleep(700);
      }
    }
    render();

    if (!G.isInstantWin(you.hand)) {
      activeId = you.id;
      say('Tới lượt bạn: rút hoặc dằn (cần từ 16 điểm mới được dằn)');
      showPanel('action-panel');
      render();
      await humanTurn();
      showPanel(null);
      const c = G.classify(you.hand);
      if (c.level === G.LEVEL.QUAC) say('Bạn quắc!');
      await sleep(500);
    }

    for (const b of bots) {
      if (!G.isInstantWin(b.hand)) await botTurn(b);
    }
    say('Nhà cái chơi...');
    await botTurn(dealer);
    await sleep(300);
    settle();
  }

  // ---------- Sự kiện ----------
  $('bet-options').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-bet]');
    if (!btn) return;
    selectedBet = parseInt(btn.dataset.bet, 10);
    renderBetOptions();
  });

  $('bet-input').addEventListener('input', (e) => {
    const amount = G.parseBet(e.target.value);
    $('btn-deal').disabled = amount === null;
    $('bet-error').textContent = amount === null
      ? `Nhập số nguyên từ ${G.MIN_BET} đến ${G.MAX_BET}`
      : '';
    if (amount === null) return;
    selectedBet = amount;
    // Chỉ cập nhật nút đang chọn, không đụng vào ô đang gõ
    for (const b of $('bet-options').children)
      b.classList.toggle('selected', Number(b.dataset.bet) === amount);
  });

  $('btn-deal').addEventListener('click', playRound);
  $('btn-hit').addEventListener('click', () => onHumanAction('hit'));
  $('btn-stand').addEventListener('click', () => onHumanAction('stand'));

  $('btn-next').addEventListener('click', () => {
    for (const p of players) resetHand(p);
    activeId = null;
    render();
    renderBetOptions();
    say('Chọn mức cược rồi chia bài');
    showPanel('bet-panel');
  });

  $('btn-rules').addEventListener('click', () => $('rules').showModal());

  // ---------- Màn hình chính ----------
  function showScreen(name) {
    $('home').classList.toggle('hidden', name !== 'home');
    $('game').classList.toggle('hidden', name !== 'game');
  }

  function startMachineGame() {
    you.chips = START_CHIPS;
    dealerNet = 0;
    activeId = null;
    for (const p of players) resetHand(p);
    render();
    renderBetOptions();
    say('Chọn mức cược rồi chia bài');
    showPanel('bet-panel');
    showScreen('game');
  }

  $('btn-vs-machine').addEventListener('click', startMachineGame);
  $('btn-menu').addEventListener('click', () => {
    $('home-note').textContent = '';
    showScreen('home');
  });
  $('btn-rules-home').addEventListener('click', () => $('rules').showModal());

  showScreen('home');
})();
