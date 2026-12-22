// ── 창문 중계 시청 ───────────────────────────────────────────
const video = document.getElementById('screen');
const message = document.getElementById('message');
const socket = io();
let pc = null;

function reset(text) {
  pc?.close();
  pc = null;
  video.srcObject = null;
  message.textContent = text;
}
function watch() {
  socket.emit('cast:watch', res => {
    if (!res.live) reset(res.reason || '지금은 송출 중인 화면이 없어요. 시작되면 자동으로 나와요.');
  });
}

socket.on('connect', watch);
socket.on('disconnect', () => reset('연결이 끊겼어요. 다시 연결하는 중…'));
socket.on('cast:live', live => (live ? watch() : reset('송출이 끝났어요. 다시 시작되면 자동으로 나와요.')));
socket.on('cast:signal', async ({ from, data }) => {
  if (data.description) {
    reset('연결하는 중…');
    const peer = pc = new RTCPeerConnection();
    peer.ontrack = e => { video.srcObject = e.streams[0]; };
    peer.onicecandidate = e => e.candidate && socket.emit('cast:signal', { to: from, data: { candidate: e.candidate } });
    peer.onconnectionstatechange = () => {
      if (peer.connectionState === 'failed') reset('송출 PC 와 직접 연결하지 못했어요. (사내망 설정일 수 있어요)');
    };
    await peer.setRemoteDescription(data.description);
    await peer.setLocalDescription();
    socket.emit('cast:signal', { to: from, data: { description: peer.localDescription } });
  } else {
    await pc?.addIceCandidate(data.candidate).catch(() => {});
  }
});
video.addEventListener('playing', () => { message.textContent = ''; });
