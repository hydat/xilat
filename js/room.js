/*
 * room.js — trạng thái phòng chơi nhiều người. Chỉ chạy trên máy chủ phòng.
 * Chủ phòng là nhà cái, khách là nhà con. Không đụng DOM hay mạng.
 */
(function (root) {
  const G = root.XiLat || require('./game.js');

  const START_CHIPS = 0; // số dư là tiền ăn (+) hoặc thua (-)
  const BETS = [10, 20, 50, 100];
  const MAX_GUESTS = 4;

  const cleanName = (name) => String(name || '').trim().slice(0, 16) || 'Người chơi';

  function newPlayer(id, name, dealer) {
    return {
      id, name: cleanName(name), dealer: !!dealer,
      chips: START_CHIPS, nextBet: 50, bet: 0,
      hand: [], playing: false, revealed: false, result: null, ready: false,
    };
  }

  class Room {
    constructor(hostName, makeDeck = () => G.shuffle(G.newDeck())) {
      this.players = [newPlayer('host', hostName, true)];
      this.makeDeck = makeDeck;
      this.deck = [];
      this.phase = 'waiting'; // waiting | playing | ended
      this.queue = [];
      this.turnId = null;
      this.turnSeq = 0; // tăng mỗi khi bắt đầu một lượt quyết định mới
      this.dealerNet = 0;
      this.message = 'Chờ người chơi vào phòng';
      this.noticeId = 0; // tăng mỗi khi có thông báo tạm (vào, rời, bị mời ra)
    }

    announce(text) {
      this.message = text;
      this.noticeId++;
    }

    /** Dòng trạng thái hiện lại sau khi thông báo tạm đã ẩn. */
    statusText() {
      if (this.phase === 'playing') return `Tới lượt ${this.find(this.turnId).name}`;
      if (this.phase === 'ended') return 'Hết ván.';
      return this.guests.length ? 'Chờ người chơi sẵn sàng' : 'Chờ người chơi vào phòng';
    }

    get dealer() { return this.players[0]; }
    get guests() { return this.players.slice(1); }
    find(id) { return this.players.find((p) => p.id === id); }

    addPlayer(id, name) {
      if (this.find(id) || this.guests.length >= MAX_GUESTS) return false;
      const p = newPlayer(id, name, false);
      this.players.push(p);
      this.announce(this.phase === 'playing'
        ? `${p.name} vào phòng, chơi từ ván sau`
        : `${p.name} đã vào phòng`);
      return true;
    }

    removePlayer(id) {
      const p = this.find(id);
      if (!p || p.dealer) return;
      this.players = this.players.filter((x) => x !== p);
      this.queue = this.queue.filter((x) => x !== id);
      this.announce(`${p.name} đã rời phòng`);
      if (this.phase !== 'playing') return;
      if (!this.guests.some((g) => g.playing)) {
        this.phase = 'waiting';
        this.turnId = null;
        for (const x of this.players) { x.hand = []; x.playing = false; x.bet = 0; }
      } else if (this.turnId === id) this.advance();
    }

    /** Chủ phòng mời một người ra. Chỉ được giữa các ván, không được khi đang chơi. */
    kick(id) {
      const p = this.find(id);
      if (!p || p.dealer || this.phase === 'playing') return false;
      this.removePlayer(id);
      this.announce(`${p.name} đã bị mời ra khỏi phòng`);
      return true;
    }

    setBet(id, amount) {
      const p = this.find(id);
      if (!p || p.dealer || this.phase === 'playing') return false;
      if (!G.isValidBet(amount)) return false;
      p.nextBet = amount;
      return true;
    }

    setReady(id, ready) {
      const p = this.find(id);
      if (!p || p.dealer || this.phase === 'playing') return false;
      p.ready = !!ready;
      return true;
    }

    /** Chỉ chia được khi có khách và tất cả khách đã sẵn sàng. */
    canStart() {
      return this.phase !== 'playing' && this.guests.length > 0 && this.guests.every((p) => p.ready);
    }

    startRound() {
      if (!this.canStart()) return false;
      if (this.deck.length < this.players.length * 5) this.deck = this.makeDeck();

      for (const p of this.players) {
        p.hand = [];
        p.result = null;
        p.revealed = false;
        p.playing = true;
        p.ready = false; // ván sau phải bấm sẵn sàng lại
        if (p.dealer) continue;
        p.bet = p.nextBet;
      }
      this.phase = 'playing';
      for (let i = 0; i < 2; i++)
        for (const p of [...this.guests, this.dealer]) p.hand.push(this.deck.pop());

      if (G.isInstantWin(this.dealer.hand)) {
        this.settle(`Nhà cái có ${G.classify(this.dealer.hand).name}, lật bài ngay.`);
        return true;
      }
      for (const p of this.guests) if (G.isInstantWin(p.hand)) p.revealed = true;
      this.queue = this.guests.filter((p) => !p.revealed).map((p) => p.id).concat('host');
      this.advance();
      return true;
    }

    advance() {
      const id = this.queue.shift();
      if (!id) { this.settle(); return; }
      this.turnId = id;
      this.turnSeq++;
      this.message = `Tới lượt ${this.find(id).name}`;
    }

    hit(id) {
      const p = this.find(id);
      if (this.phase !== 'playing' || this.turnId !== id || G.isFinished(p.hand)) return false;
      p.hand.push(this.deck.pop());
      // Đủ 5 lá thì qua lượt luôn. Quắc dưới 5 lá vẫn giữ lượt, kẻo người khác đoán được bài
      if (p.hand.length >= 5) this.advance();
      else this.turnSeq++; // đếm giờ lại
      return true;
    }

    stand(id) {
      const p = this.find(id);
      if (this.phase !== 'playing' || this.turnId !== id || !G.canStand(p.hand, p.dealer)) return false;
      this.advance();
      return true;
    }

    /** Người đang tới lượt không phản hồi kịp. */
    autoAct() {
      if (this.phase !== 'playing' || !this.turnId) return false;
      const p = this.find(this.turnId);
      return G.autoAction(p.hand, p.dealer) === 'stand' ? this.stand(p.id) : this.hit(p.id);
    }

    settle(reason) {
      this.phase = 'ended';
      this.turnId = null;
      this.queue = [];
      this.dealer.revealed = true;
      for (const p of this.guests) {
        if (!p.playing) continue;
        p.revealed = true;
        const r = G.compare(p.hand, this.dealer.hand);
        let delta = 0;
        if (r.result === 'win') delta = p.bet * r.mult;
        if (r.result === 'lose') delta = -p.bet * r.mult;
        p.chips += delta;
        this.dealerNet -= delta;
        p.result = { kind: r.result, delta };
      }
      this.message = [reason, 'Hết ván.'].filter(Boolean).join(' ');
    }

    /** Bản nhìn dành riêng cho một người: bài chưa lật của người khác không được gửi đi. */
    viewFor(id) {
      return {
        you: id,
        phase: this.phase,
        turnId: this.turnId,
        turnSeq: this.turnSeq,
        message: this.message,
        dealerNet: this.dealerNet,
        players: this.players.map((p) => ({
          id: p.id,
          name: p.name,
          dealer: p.dealer,
          chips: p.chips,
          bet: p.bet,
          nextBet: p.nextBet,
          count: p.hand.length,
          cards: p.id === id || p.revealed ? p.hand.map((c) => ({ ...c })) : null,
          result: p.result,
          ready: p.ready,
        })),
      };
    }
  }

  const api = { Room, BETS, MAX_GUESTS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.XiLatRoom = api;
})(typeof window !== 'undefined' ? window : globalThis);
