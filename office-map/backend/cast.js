// 화면 송출(시험판): 한 PC 가 창문 화면을 WebRTC 로 직접 보낸다. 서버는 연결 정보만 주고받고 영상은 거치지 않는다
const MAX_VIEWERS = 10; // 송출 PC 가 사람 수만큼 따로 올려 보내므로 제한

module.exports = function setupCast(io, isOfficeRequest) {
  let host = null;
  const viewers = new Set();
  const to = (id, event, payload) => io.to(id).emit(event, payload);

  io.on('connection', socket => {
    if (!isOfficeRequest(socket.request)) {
      socket.on('cast:start', ack => ack?.({ ok: false, reason: '사내망에서만 송출할 수 있어요' }));
      socket.on('cast:watch', ack => ack?.({ live: false, reason: '사내망에서만 볼 수 있어요' }));
      return;
    }

    socket.on('cast:start', ack => {
      if (host && host !== socket.id) return ack?.({ ok: false, reason: '이미 다른 PC 가 송출 중이에요' });
      host = socket.id;
      ack?.({ ok: true });
      socket.broadcast.emit('cast:live', true);
    });

    socket.on('cast:watch', ack => {
      if (!host) return ack?.({ live: false });
      if (!viewers.has(socket.id) && viewers.size >= MAX_VIEWERS) return ack?.({ live: false, reason: '자리가 꽉 찼어요' });
      viewers.add(socket.id);
      ack?.({ live: true });
      to(host, 'cast:viewer', socket.id);
    });

    // 연결 정보는 송출자 ↔ 시청자 사이만 전달
    socket.on('cast:signal', msg => {
      const target = msg?.to;
      const allowed = (socket.id === host && viewers.has(target)) || (viewers.has(socket.id) && target === host);
      if (allowed) to(target, 'cast:signal', { from: socket.id, data: msg.data });
    });

    const stop = () => {
      if (socket.id !== host) return;
      host = null;
      viewers.clear();
      socket.broadcast.emit('cast:live', false);
    };
    socket.on('cast:stop', stop);
    socket.on('disconnect', () => {
      if (viewers.delete(socket.id) && host) to(host, 'cast:left', socket.id);
      stop();
    });
  });
};
