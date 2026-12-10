/*
 * game.js — luật Xì Dách (thuần logic, không đụng DOM).
 * Tách riêng để sau này dùng lại làm "host" khi chơi nhiều người.
 */
(function (root) {
  const SUITS = ['♠', '♥', '♦', '♣'];
  const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];

  // Cấp độ bài (so sánh giữa các bộ)
  const LEVEL = { QUAC: 0, THUONG: 1, NGU_LINH: 2, XI_DACH: 3, XI_BAN: 4 };
  const MULT = { 4: 3, 3: 2, 2: 2, 1: 1, 0: 1 }; // hệ số thưởng theo bộ bài của người thắng

  function newDeck() {
    const d = [];
    for (const s of SUITS) for (const r of RANKS) d.push({ rank: r, suit: s });
    return d;
  }

  function shuffle(deck, rng = Math.random) {
    for (let i = deck.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
  }

  const isAce = (c) => c.rank === 'A';
  const isTen = (c) => ['10', 'J', 'Q', 'K'].includes(c.rank);

  function baseValue(c) {
    if (isAce(c)) return 0;
    if (isTen(c)) return 10;
    return parseInt(c.rank, 10);
  }

  // Giá trị của Át tuỳ số lá: 2 lá -> 11; 3 lá -> 10 hoặc 1; 4-5 lá -> 1
  function aceOptions(n) {
    if (n <= 2) return [11];
    if (n === 3) return [10, 1];
    return [1];
  }

  /** Tính điểm tốt nhất của một tay bài (<= 21 nếu có thể). */
  function points(cards) {
    const n = cards.length;
    const aces = cards.filter(isAce).length;
    const sum = cards.reduce((t, c) => t + baseValue(c), 0);
    let best = null;
    let min = Infinity;
    const opts = aceOptions(n);
    (function walk(i, total) {
      if (i === aces) {
        if (total <= 21 && (best === null || total > best)) best = total;
        if (total < min) min = total;
        return;
      }
      for (const v of opts) walk(i + 1, total + v);
    })(0, sum);
    return best !== null ? best : min;
  }

  /** Phân loại bộ bài. */
  function classify(cards) {
    const n = cards.length;
    const pts = points(cards);
    if (n === 2 && isAce(cards[0]) && isAce(cards[1]))
      return { level: LEVEL.XI_BAN, points: 22, name: 'Xì bàn' };
    if (n === 2 && pts === 21)
      return { level: LEVEL.XI_DACH, points: 21, name: 'Xì dách' };
    if (pts > 21) return { level: LEVEL.QUAC, points: pts, name: 'Quắc' };
    if (n >= 5) return { level: LEVEL.NGU_LINH, points: pts, name: 'Ngũ linh' };
    return { level: LEVEL.THUONG, points: pts, name: pts + ' điểm' };
  }

  /** Được phép dằn (dừng) chưa? Người chơi >= 16, nhà cái >= 15, hoặc đã đủ 5 lá. */
  function canStand(cards, isDealer) {
    return cards.length >= 5 || points(cards) >= (isDealer ? 15 : 16);
  }

  /** Không thể rút nữa? (Quắc dưới 5 lá vẫn phải dằn, để không lộ bài.) */
  function isFinished(cards) {
    const c = classify(cards);
    return c.level === LEVEL.QUAC || c.level >= LEVEL.NGU_LINH;
  }

  /** Bài đặc biệt (xì dách / xì bàn) ngay khi chia. */
  function isInstantWin(cards) {
    return cards.length === 2 && classify(cards).level >= LEVEL.XI_DACH;
  }

  /**
   * So bài người chơi với nhà cái.
   * Trả về { result: 'win'|'lose'|'draw', mult }.
   */
  function compare(playerCards, dealerCards) {
    const p = classify(playerCards);
    const d = classify(dealerCards);

    // Cả hai quắc: nhà cái ăn
    if (p.level === LEVEL.QUAC && d.level === LEVEL.QUAC) return { result: 'lose', mult: 1 };

    let cmp;
    if (p.level !== d.level) cmp = p.level > d.level ? 1 : -1;
    else if (p.level === LEVEL.THUONG || p.level === LEVEL.NGU_LINH)
      cmp = Math.sign(p.points - d.points);
    else cmp = 0; // xì bàn vs xì bàn, xì dách vs xì dách

    if (cmp === 0) return { result: 'draw', mult: 0 };
    return cmp > 0
      ? { result: 'win', mult: MULT[p.level] }
      : { result: 'lose', mult: MULT[d.level] };
  }

  const TURN_SECONDS = 10;

  /** Hết giờ thì hệ thống chọn thay: chưa đủ điểm thì rút, đủ rồi thì dằn. */
  const autoAction = (cards, isDealer) => (canStand(cards, isDealer) ? 'stand' : 'hit');

  const MIN_BET = 1;
  const MAX_BET = 1000;
  const isValidBet = (n) => Number.isInteger(n) && n >= MIN_BET && n <= MAX_BET;

  /** Đọc số tiền cược người dùng gõ; trả về null nếu không hợp lệ. */
  function parseBet(text) {
    const t = String(text).trim();
    return /^\d+$/.test(t) && isValidBet(Number(t)) ? Number(t) : null;
  }

  const api = {
    TURN_SECONDS, autoAction,
    MIN_BET, MAX_BET, isValidBet, parseBet,
    SUITS, RANKS, LEVEL,
    newDeck, shuffle, points, classify, canStand, isFinished, isInstantWin, compare,
  };

  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.XiLat = api;
})(typeof window !== 'undefined' ? window : globalThis);
