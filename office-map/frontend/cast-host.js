// ── 화면 송출 (창문 모드를 연 PC) ─────────────────────────────
// 이 탭을 캡처해 시청자마다 WebRTC 연결을 하나씩 만든다. UTIC 요청은 이 화면 하나분만 생긴다
export function initCastHost(socket, button, onChange) {
  const peers = new Map(); // 시청자 socketId → RTCPeerConnection
  let stream = null;

  const label = () => {
    button.textContent = stream ? `■ 송출 중지 (${peers.size}명 시청)` : '📡 이 화면 송출';
  };
  const drop = id => { peers.get(id)?.close(); peers.delete(id); label(); };

  function stop() {
    if (!stream) return;
    stream.getTracks().forEach(t => t.stop());
    stream = null;
    [...peers.keys()].forEach(drop);
    socket.emit('cast:stop');
    label();
    onChange(false);
  }

  async function start() {
    let captured;
    try {
      captured = await navigator.mediaDevices.getDisplayMedia({
        // 송출 PC 부담을 줄이려고 해상도·프레임을 제한
        video: { frameRate: 15, width: { max: 1280 }, height: { max: 720 } }, audio: false, preferCurrentTab: true,
      });
    } catch (e) { return; } // 사용자가 취소
    const res = await new Promise(done => socket.emit('cast:start', done));
    if (!res.ok) {
      captured.getTracks().forEach(t => t.stop());
      return alert(res.reason);
    }
    stream = captured;
    stream.getVideoTracks()[0].addEventListener('ended', stop); // 브라우저의 '공유 중지'
    label();
    onChange(true);
  }

  socket.on('cast:viewer', async id => {
    if (!stream) return;
    drop(id);
    const pc = new RTCPeerConnection();
    peers.set(id, pc);
    label();
    stream.getTracks().forEach(t => pc.addTrack(t, stream));
    pc.onicecandidate = e => e.candidate && socket.emit('cast:signal', { to: id, data: { candidate: e.candidate } });
    pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed' && peers.get(id) === pc) drop(id); };
    await pc.setLocalDescription();
    socket.emit('cast:signal', { to: id, data: { description: pc.localDescription } });
  });
  socket.on('cast:signal', async ({ from, data }) => {
    const pc = peers.get(from);
    if (!pc) return;
    if (data.description) await pc.setRemoteDescription(data.description);
    else await pc.addIceCandidate(data.candidate).catch(() => {});
  });
  socket.on('cast:left', drop);
  // 서버가 재시작되거나 연결이 끊기면 송출 정보가 사라지므로 멈춘다
  socket.on('disconnect', stop);

  button.addEventListener('click', () => (stream ? stop() : start()));
  label();
}
