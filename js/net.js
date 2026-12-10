/*
 * net.js — kết nối WebRTC giữa hai trình duyệt, trao đổi mã bằng tay.
 * Không có server riêng; chỉ dùng STUN công khai để biết địa chỉ của mình.
 */
(function (root) {
  const CONFIG = { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] };

  const toB64 = (bytes) => btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const fromB64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));

  const pipe = async (bytes, stream) =>
    new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(stream)).arrayBuffer());

  async function pack(desc) {
    const bytes = new TextEncoder().encode(JSON.stringify({ type: desc.type, sdp: desc.sdp }));
    if (!root.CompressionStream) return 'p' + toB64(bytes);
    return 'z' + toB64(await pipe(bytes, new CompressionStream('deflate-raw')));
  }

  async function unpack(text, expectedType) {
    // Chấp nhận cả link mời lẫn mã trần, bỏ khoảng trắng do app chat chèn vào
    const code = String(text).split('#join=').pop().replace(/\s+/g, '');
    let desc;
    try {
      let bytes = fromB64(code.slice(1));
      if (code[0] === 'z') bytes = await pipe(bytes, new DecompressionStream('deflate-raw'));
      desc = JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) {
      throw new Error('Mã không hợp lệ hoặc bị thiếu ký tự.');
    }
    if (desc.type !== expectedType) {
      throw new Error(expectedType === 'offer' ? 'Đây không phải mã mời.' : 'Đây không phải mã trả lời.');
    }
    return desc;
  }

  // Chờ thu thập đủ địa chỉ để nhét hết vào một mã duy nhất
  function gathered(pc) {
    return new Promise((resolve) => {
      if (pc.iceGatheringState === 'complete') return resolve();
      const timer = setTimeout(resolve, 4000);
      pc.addEventListener('icegatheringstatechange', () => {
        if (pc.iceGatheringState === 'complete') { clearTimeout(timer); resolve(); }
      });
    });
  }

  function makePeer(pc, handlers) {
    let channel = null;
    let closed = false;
    const peer = {
      send(msg) {
        if (channel && channel.readyState === 'open') channel.send(JSON.stringify(msg));
      },
      close() { pc.close(); },
    };
    const down = () => {
      if (closed) return;
      closed = true;
      pc.close();
      handlers.close(peer);
    };
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') down();
    });
    peer.attach = (ch) => {
      channel = ch;
      ch.onopen = () => handlers.open(peer);
      ch.onclose = down;
      ch.onmessage = (e) => {
        let msg;
        try { msg = JSON.parse(e.data); } catch (err) { return; }
        if (msg && typeof msg === 'object') handlers.message(peer, msg);
      };
    };
    return peer;
  }

  /** Chủ phòng: tạo mã mời cho một người. */
  async function createInvite(handlers) {
    const pc = new RTCPeerConnection(CONFIG);
    const peer = makePeer(pc, handlers);
    peer.attach(pc.createDataChannel('xilat'));
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    return {
      peer,
      code: await pack(pc.localDescription),
      async accept(answerCode) {
        await pc.setRemoteDescription(await unpack(answerCode, 'answer'));
      },
    };
  }

  /** Khách: nhận mã mời, trả về mã trả lời. */
  async function join(inviteCode, handlers) {
    const offer = await unpack(inviteCode, 'offer');
    const pc = new RTCPeerConnection(CONFIG);
    const peer = makePeer(pc, handlers);
    pc.ondatachannel = (e) => peer.attach(e.channel);
    await pc.setRemoteDescription(offer);
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    return { peer, code: await pack(pc.localDescription) };
  }

  root.XiLatNet = { createInvite, join };
})(window);
