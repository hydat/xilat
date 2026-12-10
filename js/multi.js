/*
 * multi.js — giao diện chơi với người.
 * Chủ phòng giữ Room và gửi cho mỗi khách một bản nhìn riêng; khách chỉ gửi hành động.
 */
(function () {
  const G = window.XiLat;
  const Net = window.XiLatNet;
  const { Room, BETS, MAX_GUESTS } = window.XiLatRoom;
  const { esc, cardHTML, scoreLabel, money } = window.XiLatView;
  const $ = (id) => document.getElementById(id);
  const NOTICE_MS = 4000;          // thông báo tạm tự ẩn sau chừng này
  const NOTICE_KEY = 'xilat-notice';
  const BET_ERROR = `Nhập số nguyên từ ${G.MIN_BET} đến ${G.MAX_BET}`;

  let room = null;      // chỉ có ở chủ phòng
  let hostLink = null;  // chỉ có ở khách: đường nối tới chủ phòng
  let view = null;
  let invite = null;    // lời mời đang chờ mã trả lời
  const peers = new Map(); // id -> peer (ở chủ phòng)
  let nextId = 1;
  let closing = false; // ở khách: chủ động rời hoặc đã xử lý việc ngắt kết nối
  let inRoom = false; // ở khách: đang ngồi trong phòng
  let seenNotice = 0; // ở chủ phòng: thông báo tạm đã hẹn giờ ẩn
  const flashTimers = {};
  let turnTimer = null; // chủ phòng: hẹn giờ tự quyết định
  let timedSeq = null;  // lượt đang được đếm
  let deadline = 0;     // chủ phòng: thời điểm hết giờ
  let countdownEnd = 0; // mọi máy: để hiển thị đồng hồ

  const myName = () => $('m-name').value.trim();

  function step(name) {
    for (const id of ['m-start', 'm-join', 'm-room'])
      $(id).classList.toggle('hidden', id !== name);
    // Ô tên dùng cho cả tạo phòng lẫn vào phòng (kể cả khi mở từ link mời)
    $('m-name-box').classList.toggle('hidden', name === 'm-room');
  }

  function openMulti() {
    $('home').classList.add('hidden');
    $('multi').classList.remove('hidden');
  }

  async function copy(fieldId, button) {
    const field = $(fieldId);
    try {
      await navigator.clipboard.writeText(field.value);
    } catch (e) {
      field.select();
      document.execCommand('copy');
    }
    const old = button.textContent;
    button.textContent = 'Đã chép';
    setTimeout(() => { button.textContent = old; }, 1200);
  }

  // ---------- Chủ phòng ----------
  // Chỉ đếm lại khi sang lượt mới hoặc vừa rút thêm, không đếm lại vì tin nhắn khác
  function syncTimer() {
    if (room.phase !== 'playing') {
      clearTimeout(turnTimer);
      timedSeq = null;
    } else if (timedSeq !== room.turnSeq) {
      clearTimeout(turnTimer);
      timedSeq = room.turnSeq;
      deadline = Date.now() + G.TURN_SECONDS * 1000;
      turnTimer = setTimeout(() => { room.autoAct(); broadcast(); }, G.TURN_SECONDS * 1000);
    }
  }

  // Thông báo trong một ô chữ, tự ẩn sau vài giây
  function flash(id, text) {
    clearTimeout(flashTimers[id]);
    $(id).textContent = text;
    flashTimers[id] = setTimeout(() => { $(id).textContent = ''; }, NOTICE_MS);
  }

  function hideNoticeLater() {
    if (room.noticeId === seenNotice) return;
    seenNotice = room.noticeId;
    const notice = room.message;
    setTimeout(() => {
      if (room.message !== notice) return; // đã có thông báo mới hơn
      room.message = room.statusText();
      broadcast();
    }, NOTICE_MS);
  }

  function broadcast() {
    hideNoticeLater();
    syncTimer();
    // Gửi số mili giây còn lại, vì đồng hồ các máy có thể lệch nhau
    const timeLeft = room.phase === 'playing' ? Math.max(0, deadline - Date.now()) : 0;
    for (const [id, peer] of peers) peer.send({ type: 'view', view: { ...room.viewFor(id), timeLeft } });
    view = { ...room.viewFor('host'), timeLeft };
    render();
  }

  function showCountdown() {
    const running = view && view.phase === 'playing';
    const seconds = Math.max(0, Math.ceil((countdownEnd - Date.now()) / 1000));
    $('m-timer').textContent = running ? `⏱ ${seconds}s` : '';
  }

  const hostHandlers = {
    open() {},
    message(peer, msg) {
      if (peer.kicked) return;
      if (msg.type === 'join') {
        if (peer.id) return;
        const id = 'p' + nextId++;
        if (!room.addPlayer(id, msg.name)) { peer.send({ type: 'full' }); return; }
        peer.id = id;
        peers.set(id, peer);
        if (invite && invite.peer === peer) closeInvite();
      } else if (!peer.id) return;
      else if (msg.type === 'leave') {
        peers.delete(peer.id);
        room.removePlayer(peer.id);
        peer.id = null;
      }
      else if (msg.type === 'hit') { if (msg.seq === room.turnSeq) room.hit(peer.id); }
      else if (msg.type === 'stand') { if (msg.seq === room.turnSeq) room.stand(peer.id); }
      else if (msg.type === 'bet') room.setBet(peer.id, msg.amount);
      else if (msg.type === 'ready') room.setReady(peer.id, msg.ready);
      else return;
      broadcast();
    },
    close(peer) {
      if (!peer.id || !peers.has(peer.id)) return;
      peers.delete(peer.id);
      room.removePlayer(peer.id);
      broadcast();
    },
  };

  function kickPlayer(id) {
    const target = room.find(id);
    if (!target || room.phase === 'playing') return;
    if (!confirm(`Mời ${target.name} ra khỏi phòng?`)) return;
    if (!room.kick(id)) return;
    const peer = peers.get(id);
    peers.delete(id); // bỏ khỏi danh sách trước, để tin nhắn đến muộn không còn tác dụng
    if (peer) {
      peer.id = null;
      peer.kicked = true;
      peer.send({ type: 'kicked' });
      setTimeout(() => peer.close(), 500); // chờ tin nhắn đi rồi mới đóng
    }
    broadcast();
  }

  function createRoom() {
    room = new Room(myName() || 'Chủ phòng');
    step('m-room');
    broadcast();
  }

  function closeInvite() {
    invite = null;
    $('m-invite-box').classList.add('hidden');
    $('m-invite').value = $('m-answer').value = $('m-invite-error').textContent = '';
  }

  async function makeInvite() {
    if (invite) invite.peer.close();
    closeInvite();
    $('m-btn-invite').disabled = true;
    try {
      invite = await Net.createInvite(hostHandlers);
      $('m-invite').value = location.protocol.startsWith('http')
        ? `${location.origin}${location.pathname}#join=${invite.code}`
        : invite.code;
      $('m-invite-box').classList.remove('hidden');
    } catch (e) {
      flash('m-invite-error', 'Không tạo được mã mời: ' + e.message);
    }
    $('m-btn-invite').disabled = false;
  }

  async function acceptAnswer() {
    if (!invite) return;
    clearTimeout(flashTimers['m-invite-error']);
    $('m-invite-error').textContent = '';
    try {
      await invite.accept($('m-answer').value);
      $('m-invite-error').textContent = 'Đang kết nối...';
    } catch (e) {
      flash('m-invite-error', e.message);
    }
  }

  // ---------- Khách ----------
  const guestHandlers = {
    open(peer) { peer.send({ type: 'join', name: myName() }); },
    message(peer, msg) {
      if (msg.type === 'view') {
        view = msg.view;
        setInRoom(true);
        step('m-room');
        render();
      } else if (msg.type === 'kicked') {
        goHome('Bạn đã bị chủ phòng mời ra khỏi phòng.');
      } else if (msg.type === 'full') flash('m-join-error', 'Phòng đã đủ người.');
    },
    close() {
      if (closing) return;
      if (inRoom) goHome('Mất kết nối với chủ phòng.');
      else flash('m-join-error', 'Kết nối không thành công. Hãy xin mã mời mới.');
    },
  };

  function setInRoom(value) {
    inRoom = value;
    $('m-btn-menu').textContent = value ? 'Rời phòng' : '← Menu';
    $('m-btn-menu').classList.toggle('leave', value);
  }

  // Tải lại để trang chủ có trạng thái sạch; thông báo được mang theo
  function goHome(notice) {
    closing = true;
    hostLink.close();
    sessionStorage.setItem(NOTICE_KEY, notice);
    history.replaceState(null, '', location.pathname);
    location.reload();
  }

  async function joinRoom() {
    $('m-join-error').textContent = '';
    if (!myName()) {
      flash('m-join-error', 'Bạn cần điền tên trước khi vào phòng.');
      $('m-name').focus();
      return;
    }
    $('m-btn-answer').disabled = true;
    try {
      closing = true;
      if (hostLink) hostLink.close();
      closing = false;
      const res = await Net.join($('m-offer').value, guestHandlers);
      hostLink = res.peer;
      $('m-reply').value = res.code;
      $('m-reply-box').classList.remove('hidden');
      $('m-name').readOnly = true; // tên được gửi khi kết nối mở, không cho xoá giữa chừng
    } catch (e) {
      flash('m-join-error', e.message);
    }
    $('m-btn-answer').disabled = false;
  }

  function act(type, extra) {
    if (room) {
      if (type === 'hit') room.hit('host');
      else if (type === 'stand') room.stand('host');
      broadcast();
    } else if (hostLink) hostLink.send({ type, ...extra });
  }

  // ---------- Vẽ bàn ----------
  function resultText(r) {
    if (!r) return '';
    if (r.kind === 'draw') return 'Hoà';
    return r.kind === 'win' ? `Thắng +${Number(r.delta)}` : `Thua ${Number(r.delta)}`;
  }

  function seatHTML(p) {
    const cls = ['seat'];
    if (view.turnId === p.id) cls.push('active');
    if (p.result) cls.push(esc(p.result.kind));
    const sub = p.dealer
      ? `Nhà cái · Tiền: ${money(view.dealerNet)}`
      : `Tiền: ${money(p.chips)}${p.bet ? ' · Cược: ' + Number(p.bet) : ''}`;
    const cards = p.cards
      ? p.cards.map((c) => cardHTML(c)).join('')
      : Array.from({ length: p.count }, () => cardHTML(null, false)).join('');
    const score = p.cards ? scoreLabel(p.cards) : (p.count ? Number(p.count) + ' lá' : '');
    return `
      <div class="${cls.join(' ')}">
        <div class="name">${esc(p.name)}${p.id === view.you ? ' (bạn)' : ''}</div>
        <div class="sub">${sub}</div>
        <div class="hand">${cards}</div>
        <div class="score">${esc(score)}</div>
        <div class="result">${resultText(p.result)}</div>
        ${room && !p.dealer && view.phase !== 'playing' ? `<button class="kick" data-kick="${esc(p.id)}">Mời ra</button>` : ''}
        ${!p.dealer && view.phase !== 'playing' ? `<div class="ready${p.ready ? ' on' : ''}">${p.ready ? '✓ Sẵn sàng' : 'Chưa sẵn sàng'}</div>` : ''}
      </div>`;
  }

  function render() {
    countdownEnd = Date.now() + Number(view.timeLeft || 0);
    showCountdown();
    const me = view.players.find((p) => p.id === view.you);
    const playing = view.phase === 'playing';
    const myTurn = playing && view.turnId === view.you;

    $('m-dealer-row').innerHTML = view.players.filter((p) => p.dealer).map(seatHTML).join('');
    $('m-guest-row').innerHTML = view.players.filter((p) => !p.dealer).map(seatHTML).join('');
    let message = view.message;
    if (myTurn && G.isFinished(me.cards)) {
      message = 'Bạn đã quắc. Bấm Dằn để kết thúc lượt.';
    } else if (myTurn) {
      message = `Tới lượt bạn: rút hoặc dằn (từ ${me.dealer ? 15 : 16} điểm mới được dằn)`;
    }
    $('m-message').textContent = message;

    $('m-actions').classList.toggle('hidden', !myTurn);
    if (myTurn) {
      $('m-btn-hit').disabled = G.isFinished(me.cards);
      $('m-btn-stand').disabled = !G.canStand(me.cards, me.dealer);
    }

    $('m-bets').classList.toggle('hidden', me.dealer || playing);
    $('m-bet-options').innerHTML = BETS.map((b) =>
      `<button class="chip${b === me.nextBet ? ' selected' : ''}" data-bet="${b}">${b}</button>`
    ).join('');

    // Không ghi đè ô nhập khi người chơi đang gõ
    if (document.activeElement !== $('m-bet-input')) {
      $('m-bet-input').value = me.nextBet;
      showBetError(false);
    }
    $('m-btn-ready').textContent = me.ready ? 'Huỷ sẵn sàng' : 'Sẵn sàng';
    $('m-btn-ready').classList.toggle('primary', !me.ready);

    $('m-host-tools').classList.toggle('hidden', !room);
    if (room) {
      $('m-btn-deal').disabled = !room.canStart();
      const readyCount = room.guests.filter((g) => g.ready).length;
      $('m-ready-count').textContent = !playing && room.guests.length
        ? `Sẵn sàng: ${readyCount}/${room.guests.length}`
        : '';
      $('m-btn-invite').classList.toggle('hidden', room.guests.length >= MAX_GUESTS);
    }
  }

  function showBetError(invalid) {
    $('m-bet-error').textContent = invalid ? BET_ERROR : '';
    $('m-btn-ready').disabled = invalid;
  }

  // ---------- Sự kiện ----------
  $('btn-vs-people').addEventListener('click', () => { openMulti(); step('m-start'); });
  // Tải lại trang để đóng sạch mọi kết nối
  $('m-btn-menu').addEventListener('click', () => {
    if (inRoom && !confirm('Bạn chắc chắn muốn rời phòng? Số tiền hiện tại sẽ mất.')) return;
    if (room && peers.size && !confirm('Đóng phòng? Tất cả người chơi sẽ bị ngắt kết nối.')) return;
    if (inRoom) hostLink.send({ type: 'leave' }); // báo trước để chủ phòng xoá chỗ ngay
    closing = true;
    setTimeout(() => {
      if (hostLink) hostLink.close();
      for (const peer of peers.values()) peer.close();
      history.replaceState(null, '', location.pathname);
      location.reload();
    }, inRoom ? 300 : 0);
  });
  $('m-btn-rules').addEventListener('click', () => $('rules').showModal());
  $('m-btn-create').addEventListener('click', createRoom);
  $('m-btn-join').addEventListener('click', () => step('m-join'));
  $('m-btn-answer').addEventListener('click', joinRoom);
  $('m-btn-invite').addEventListener('click', makeInvite);
  $('m-btn-accept').addEventListener('click', acceptAnswer);
  $('m-btn-copy-invite').addEventListener('click', (e) => copy('m-invite', e.target));
  $('m-btn-copy-reply').addEventListener('click', (e) => copy('m-reply', e.target));
  $('m-btn-hit').addEventListener('click', () => act('hit', { seq: view.turnSeq }));
  $('m-btn-stand').addEventListener('click', () => act('stand', { seq: view.turnSeq }));
  setInterval(showCountdown, 200);
  $('m-guest-row').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-kick]');
    if (btn && room) kickPlayer(btn.dataset.kick);
  });
  $('m-btn-ready').addEventListener('click', () => {
    const me = view.players.find((p) => p.id === view.you);
    act('ready', { ready: !me.ready });
  });
  $('m-btn-deal').addEventListener('click', () => { room.startRound(); broadcast(); });
  $('m-bet-options').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-bet]');
    if (!btn) return;
    $('m-bet-input').value = btn.dataset.bet;
    showBetError(false);
    act('bet', { amount: Number(btn.dataset.bet) });
  });
  $('m-bet-input').addEventListener('input', (e) => {
    const amount = G.parseBet(e.target.value);
    showBetError(amount === null);
    if (amount !== null) act('bet', { amount });
    else act('ready', { ready: false }); // số cược sai thì không được tính là sẵn sàng
  });
  window.addEventListener('beforeunload', (e) => {
    if (room && peers.size) e.preventDefault();
  });
  window.addEventListener('pagehide', () => {
    closing = true;
    if (hostLink) hostLink.close();
    for (const peer of peers.values()) peer.close();
  });

  // Mở từ link mời
  function openFromLink() {
    if (!location.hash.startsWith('#join=')) return;
    openMulti();
    step('m-join');
    $('m-offer').value = location.hash.slice('#join='.length);
  }
  window.addEventListener('hashchange', openFromLink);
  openFromLink();

  // Thông báo còn lại sau khi bị đưa về trang chủ
  const notice = sessionStorage.getItem(NOTICE_KEY);
  if (notice) {
    sessionStorage.removeItem(NOTICE_KEY);
    flash('home-note', notice);
  }
})();
