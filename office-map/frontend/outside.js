// ── 창문 (바깥 구경) ────────────────────────────────
// 사내망: 서울숲 주변 교차로 CCTV(UTIC 영상 페이지를 iframe 으로), 대표는 한양대.
//         고속도로·국도(국가교통정보센터, HLS)는 보조 탭
//         우측 패널 하단에는 한양대 정지 이미지 한 장 (영상은 팝업에서만 — 지도와 함께 돌리면 끊김)
// 사외망: 고속도로·국도만. 우측 패널 하단에는 접속 시점의 화면 한 장을 캡처해 둔다
// 팝업을 보는 동안에는
// body.outside-viewing 으로 3D 렌더링·애니메이션을 멈춰 영상에 성능을 몰아준다
import { NEAR_CAMERAS } from './outside-cameras.js';
import { createScene, LIVE_TIME } from './outside-scene.js';

const HLS_URL = 'https://cdn.jsdelivr.net/npm/hls.js@1.5.17/dist/hls.min.js';
const OFFICE = { lat: 37.5444, lon: 127.0374 };
const MAX_KM = 20;          // 서울숲에서 이 거리 안의 지점만
const MAX_PER_ROAD = 8;
const LIST_TTL = 5 * 60 * 1000;
const RETRY_DELAY = 30 * 1000;
const CAPTURE_TIMEOUT = 15 * 1000;
const FIRST_RETRY_DELAY = 3 * 1000; // 영상 서버가 가끔 404 를 내서 한 번은 빨리 다시 시도
// 계속 실패할 때는 뜸하게 다시 시도 (ITS 는 월 호출 한도가 있다)
const LONG_RETRY_DELAY = 10 * 60 * 1000;
const BRIEF = `리소스 조절 때문에 ${LIVE_TIME / 60000}분만 보여드려요`;

let listCache = { at: 0, promise: null };
let configPromise = null;

function getConfig() {
  configPromise ||= fetch('/api/outside')
    .then(r => { if (!r.ok) throw new Error(r.status); return r.json(); })
    .catch(e => { configPromise = null; throw e; });
  return configPromise;
}

// 도로별로 묶은 목록. 도로는 가장 가까운 지점 순, 지점도 가까운 순
function getRoads() {
  if (!listCache.promise || Date.now() - listCache.at > LIST_TTL) {
    const promise = fetchRoads();
    listCache = { at: Date.now(), promise };
    promise.catch(() => { listCache.promise = null; });
  }
  return listCache.promise;
}

async function fetchRoads() {
  const { apiKey } = await getConfig();

  // ex: 고속도로, its: 국도
  const results = await Promise.allSettled(['ex', 'its'].map(async type => {
    const params = new URLSearchParams({
      apiKey, type, cctvType: '4', getType: 'json',
      minX: '126.80', maxX: '127.30', minY: '37.35', maxY: '37.75',
    });
    const r = await fetch(`https://openapi.its.go.kr:9443/cctvInfo?${params}`, { signal: AbortSignal.timeout(10000) });
    if (!r.ok) throw new Error(r.status);
    return (await r.json()).response?.data || [];
  }));

  const cameras = results
    .flatMap(r => r.status === 'fulfilled' ? r.value : [])
    .map(c => {
      const [, road = '기타', spot] = c.cctvname.trim().match(/^(?:\[(.+?)\])?\s*(.*)$/);
      return {
        road: road.replace(/\s/g, '').replace(/^국도(\d+)$/, '국도$1호선'),
        spot: spot || road,
        url: c.cctvurl,
        km: Math.hypot((c.coordy - OFFICE.lat) * 111, (c.coordx - OFFICE.lon) * 88.2),
      };
    })
    .filter(c => c.km <= MAX_KM && !c.spot.includes('터널')) // 터널 안은 바깥이 안 보임
    .sort((a, b) => a.km - b.km);

  const roads = new Map();
  for (const c of cameras) {
    if (!roads.has(c.road)) roads.set(c.road, []);
    if (roads.get(c.road).length < MAX_PER_ROAD) roads.get(c.road).push(c);
  }
  if (!roads.size) throw new Error('CCTV 0건');
  return [...roads].map(([name, list]) => ({ name, cameras: list }));
}

let hlsLoading = null;
function loadHls() {
  hlsLoading ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = HLS_URL;
    s.onload = () => resolve(window.Hls);
    s.onerror = () => { hlsLoading = null; s.remove(); reject(new Error('hls.js')); };
    document.head.appendChild(s);
  });
  return hlsLoading;
}

// <video> 하나를 맡는 재생기
function createPlayer(video, onFail) {
  let hls = null;
  let session = 0; // 멈추거나 다른 영상을 고르면 이전 요청은 버린다

  function stop() {
    session++;
    if (hls) { hls.destroy(); hls = null; }
    video.removeAttribute('src');
    video.load();
  }

  async function play(url) {
    stop();
    const mine = session;
    // hls.js 우선, 지원하지 않는 브라우저(구형 iOS)는 <video> 기본 재생
    const Hls = await loadHls().catch(() => null);
    if (mine !== session) return;
    if (Hls?.isSupported()) {
      hls = new Hls();
      hls.on(Hls.Events.ERROR, (_, data) => { if (data.fatal) onFail(); });
      hls.loadSource(url);
      hls.attachMedia(video);
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = url;
    } else {
      return onFail();
    }
    video.play().catch(() => {});
  }

  video.addEventListener('error', () => { if (video.getAttribute('src')) onFail(); });
  return { play, stop };
}

export function initOutside() {
  const modal   = document.getElementById('outside-modal');
  const video   = document.getElementById('outside-video');
  const roadsEl = document.getElementById('outside-roads');
  const spotsEl = document.getElementById('outside-spots');
  const status  = document.getElementById('outside-status');

  const sourceEl = document.getElementById('outside-sources');
  const uticBox  = document.getElementById('outside-utic');
  const windowLink = document.getElementById('outside-window-link');
  const credit   = document.getElementById('outside-credit');
  const replayButton = document.getElementById('outside-replay');

  const preview       = document.getElementById('outside-preview');
  const previewCanvas = document.getElementById('outside-preview-canvas');
  const previewName   = document.getElementById('outside-preview-name');

  // ── 팝업 ──
  let opened = 0; // 닫은 뒤 도착한 목록 응답은 무시
  const fail = () => { status.textContent = '영상을 불러오지 못했어요. 다른 지점을 고르거나 잠시 후 다시 열어 주세요.'; };
  let current = null;  // 팝업에서 보는 지점
  let retried = false;
  let retryTimer = null;
  const player = createPlayer(video, () => {
    if (retried) return fail();
    retried = true;
    status.textContent = '다시 연결하는 중…';
    clearTimeout(retryTimer);
    retryTimer = setTimeout(() => player.play(current.url), FIRST_RETRY_DELAY);
  });

  function pick(container, items, label, name, onPick) {
    const select = document.createElement('select');
    select.className = 'outside-select';
    select.setAttribute('aria-label', name);
    select.replaceChildren(...items.map((item, i) => new Option(label(item), i)));
    select.addEventListener('change', () => onPick(items[select.value]));
    container.replaceChildren(select);
    onPick(items[0]);
  }

  function showCamera(camera) {
    clearTimeout(retryTimer);
    current = camera;
    retried = false;
    status.textContent = '영상 불러오는 중…';
    player.play(camera.url);
  }

  const scene = createScene(uticBox, {
    onLive() {
      status.classList.remove('is-loading');
      status.textContent = `● 실시간 · ${BRIEF}`;
    },
    onEnd: showEnded,
    onLost: showEnded,
  });
  function showEnded() {
    status.classList.remove('is-loading');
    status.textContent = `${scene.time ? `🕒 ${scene.time} 화면 · ` : ''}${BRIEF}`;
    replayButton.hidden = false;
  }

  function showNear(camera, key) {
    replayButton.hidden = true;
    scene.play(camera, key);
    const now = scene.time ? ` · 지금은 ${scene.time} 화면이에요` : scene.hasStill ? ' · 지금은 저장해 둔 사진이에요' : '';
    status.classList.add('is-loading');
    status.textContent = `실시간 영상 불러오는 중 (10초쯤)${now}`;
    replayButton.onclick = () => showNear(camera, key);
  }

  function setMode(near) {
    clearTimeout(retryTimer);
    player.stop();
    scene.stop();
    replayButton.hidden = true;
    status.classList.remove('is-loading');
    spotsEl.innerHTML = roadsEl.innerHTML = '';
    uticBox.hidden = !near;
    windowLink.hidden = !near; // 창문 모드 입구는 진짜 창문에서만
    roadsEl.hidden = video.hidden = near;
    credit.textContent = near
      ? '거리는 서울숲 기준 · 출처: 경찰청 도시교통정보센터(UTIC) · 서울교통정보센터'
      : '고속도로·국도 CCTV · 거리는 서울숲 기준 · 출처: 국가교통정보센터';
  }

  function showNearList(key) {
    opened++;
    setMode(true);
    pick(spotsEl, NEAR_CAMERAS, c => `${c.name} · ${c.km.toFixed(1)}km`, '볼 곳 선택', c => showNear(c, key));
  }

  // fallback: 목록을 못 받았을 때 대신 보여줄 화면
  async function showHighway(fallback) {
    const mine = ++opened;
    setMode(false);
    status.textContent = '도로 목록 불러오는 중…';
    try {
      const roads = await getRoads();
      if (mine !== opened) return;
      pick(roadsEl, roads, r => r.name, '도로 선택', road =>
        pick(spotsEl, road.cameras, c => `${c.spot} · ${c.km.toFixed(1)}km`, '지점 선택', showCamera));
    } catch (e) {
      if (mine !== opened) return;
      if (!fallback) return fail();
      fallback();
      status.textContent = '고속도로 영상을 지금 불러올 수 없어 진짜 창문(서울숲 주변)을 보여드려요';
    }
  }

  // 창문의 두 갈래: 진짜 창문(서울숲 주변, UTIC) / 고속도로 상황(ITS)
  // UTIC 요청을 아끼려고 처음에는 고속도로를 보여주고, 진짜 창문은 누를 때만 연다
  function showSources(key) {
    const make = (kind, title, sub) => {
      const b = document.createElement('button');
      b.className = `outside-source-tab outside-source-tab--${kind}`;
      const strong = document.createElement('b');
      strong.textContent = title;
      const small = document.createElement('span');
      small.textContent = sub;
      b.append(strong, small);
      sourceEl.appendChild(b);
      return b;
    };
    const near = make('near', '🪟 진짜 창문', '서울숲 주변 거리 풍경');
    const road = make('road', '🛣 고속도로 상황', '고속도로·국도 교통');
    const select = tab => [near, road].forEach(b => {
      b.classList.toggle('is-active', b === tab);
      b.setAttribute('aria-pressed', b === tab);
    });
    const showWindow = () => { select(near); showNearList(key); };
    const showRoad = () => {
      select(road);
      // 고속도로를 못 불러오면(ITS 월 호출 한도 초과 등) 진짜 창문으로 대신 보여준다
      showHighway(showWindow);
    };
    near.addEventListener('click', showWindow);
    road.addEventListener('click', showRoad);
    showRoad();
  }

  async function open() {
    modal.hidden = false;
    const mine = ++opened;
    document.body.classList.add('outside-viewing');
    stopCapture();
    sourceEl.innerHTML = '';
    setMode(false);
    status.textContent = '불러오는 중…';
    try {
      const { apiKey, uticKey } = await getConfig();
      if (mine !== opened) return;
      sourceEl.hidden = !(uticKey && apiKey); // 사내망에서만 두 갈래 중 선택
      if (!uticKey) return showHighway();
      if (!apiKey) return showNearList(uticKey);
      showSources(uticKey);
    } catch (e) {
      if (mine === opened) fail();
    }
  }

  function close() {
    opened++;
    modal.hidden = true;
    clearTimeout(retryTimer);
    player.stop();
    scene.stop();
    document.body.classList.remove('outside-viewing');
    capture();
  }

  // ── 우측 패널 하단 미리보기: 대표(서울숲에서 가장 가까운 지점) 화면 한 장 ──
  // 화면에 없는 <video> 로 첫 프레임만 받아 canvas 에 옮기고 바로 끊는다
  const grabber = document.createElement('video');
  grabber.muted = true;
  grabber.playsInline = true;
  let captured = false;
  let capturing = false;
  let captureRun = 0;
  let fails = 0;
  let blockedUntil = 0; // 목록을 못 받은 뒤에는 창 크기가 바뀌어도 바로 다시 부르지 않는다
  let timer = null;
  let label = '';

  const grabPlayer = createPlayer(grabber, () => retryCapture());

  function stopCapture() {
    captureRun++;
    capturing = false;
    clearTimeout(timer);
    grabPlayer.stop();
  }

  function retryCapture() {
    stopCapture();
    previewName.textContent = '화면을 다시 가져오는 중…';
    const delay = fails === 0 ? FIRST_RETRY_DELAY : fails < 3 ? RETRY_DELAY : LONG_RETRY_DELAY;
    fails++;
    timer = setTimeout(capture, delay);
  }

  // 패널이 보일 때 한 번만 (모바일은 패널이 숨겨져 있어 받지 않음)
  async function capture() {
    if (captured || capturing || Date.now() < blockedUntil || !modal.hidden || preview.offsetParent === null) return;
    capturing = true;
    clearTimeout(timer);
    const mine = ++captureRun;
    try {
      // 사내망: UTIC 영상은 캡처할 수 없어 미리 저장해 둔 한양대 이미지를 보여준다.
      // UTIC 을 숨겼을 때도 이 이미지는 쓴다 (서버가 사내망에만 준다)
      const { office } = await getConfig();
      if (office) {
        const image = new Image();
        image.src = '/api/outside/still';
        await image.decode();
        if (mine !== captureRun) return;
        previewCanvas.width = image.naturalWidth;
        previewCanvas.height = image.naturalHeight;
        previewCanvas.getContext('2d').drawImage(image, 0, 0);
        preview.classList.add('outside-preview--near');
        previewName.textContent = `${NEAR_CAMERAS[0].name} 앞 · 저장된 화면 · 눌러서 영상 보기`;
        captured = true;
        capturing = false;
        return;
      }
      const roads = await getRoads().catch(() => null);
      if (mine !== captureRun) return;
      if (!roads) {
        capturing = false;
        blockedUntil = Date.now() + LONG_RETRY_DELAY;
        previewName.textContent = '고속도로 영상을 지금 불러올 수 없어요';
        timer = setTimeout(capture, LONG_RETRY_DELAY);
        return;
      }
      const [camera] = roads[0].cameras;
      if (mine !== captureRun) return;
      label = `${camera.road} ${camera.spot} · ${camera.km.toFixed(1)}km`;
      grabPlayer.play(camera.url);
      timer = setTimeout(retryCapture, CAPTURE_TIMEOUT); // 오류 없이 멈춰 있는 경우
    } catch (e) {
      if (mine === captureRun) retryCapture();
    }
  }

  grabber.addEventListener('loadeddata', () => {
    if (!capturing) return;
    previewCanvas.width = grabber.videoWidth;
    previewCanvas.height = grabber.videoHeight;
    previewCanvas.getContext('2d').drawImage(grabber, 0, 0);
    captured = true;
    const time = new Date().toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
    previewName.textContent = `${label} · ${time} 화면 · 눌러서 실시간 보기`;
    stopCapture();
  });

  video.addEventListener('playing', () => { status.textContent = '● 실시간'; });
  // 창문 모드는 사내망에서만 되므로, 사내망일 때 눈에 띄는 입구를 보여준다
  getConfig().then(({ uticKey }) => {
    if (uticKey) document.querySelectorAll('.window-mode-cta:not(#outside-window-link)').forEach(a => { a.hidden = false; });
  }).catch(() => {});
  document.getElementById('outside-btn').addEventListener('click', open);
  preview.addEventListener('click', open);
  document.getElementById('outside-close').addEventListener('click', close);
  windowLink.addEventListener('click', close); // 새 탭의 창문 모드로 넘어가면 팝업 영상은 끊는다
  modal.addEventListener('click', e => { if (e.target === modal) close(); });
  window.addEventListener('keydown', e => { if (e.key === 'Escape' && !modal.hidden) close(); });
  window.addEventListener('resize', () => { capture(); scene.fit(); });
  // 켜 둔 화면도 시간대가 바뀌면 정지 이미지를 새로 받는다 (사내망 이미지에만 해당)
  setInterval(() => {
    if (!preview.classList.contains('outside-preview--near') || document.hidden) return;
    captured = false;
    capture();
  }, 10 * 60 * 1000);
  preview.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });

  capture();
}
