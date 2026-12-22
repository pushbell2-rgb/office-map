// 메인 화면의 한양대 정지 이미지를 시간대별로 고른다
// assets/still/{슬롯}.jpg 를 넣으면 바로 쓰이고, 없는 슬롯은 afternoon.jpg 를 보여준다
const fs = require('fs');
const path = require('path');

const DIR = path.join(__dirname, 'assets/still');
const SEOUL = { lat: 37.5444, lon: 127.0374 };

// 서울의 그날 일출·일몰 시각 (KST, 시 단위 소수). NOAA 근사식, 오차 몇 분
function sunTimes(date) {
  const rad = Math.PI / 180;
  const kst = new Date(date.getTime() + 9 * 3600 * 1000);
  const day = Math.floor((kst - Date.UTC(kst.getUTCFullYear(), 0, 0)) / 86400000);
  const g = 2 * Math.PI / 365 * (day - 1);
  const eqTime = 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g)
    - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g)); // 분
  const decl = 0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g)
    - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g);
  const half = Math.acos(Math.cos(90.833 * rad) / (Math.cos(SEOUL.lat * rad) * Math.cos(decl))
    - Math.tan(SEOUL.lat * rad) * Math.tan(decl)) / rad; // 도
  const noon = 12 + 9 - SEOUL.lon / 15 - eqTime / 60;
  return { sunrise: noon - half / 15, sunset: noon + half / 15, hour: kst.getUTCHours() + kst.getUTCMinutes() / 60 };
}

function slotAt(date = new Date()) {
  const { sunrise, sunset, hour } = sunTimes(date);
  if (hour < sunrise - 1.5) return 'night';     // 밤
  if (hour < sunrise - 0.5) return 'dawn';      // 새벽
  if (hour < sunrise + 0.5) return 'sunrise';   // 해 뜰 때
  if (hour < 12) return 'morning';              // 아침
  if (hour < sunset - 0.75) return 'afternoon'; // 오후
  if (hour < sunset + 0.5) return 'sunset';     // 해 질 때
  return 'night';
}

function stillPath(date) {
  const file = path.join(DIR, `${slotAt(date)}.jpg`);
  return fs.existsSync(file) ? file : path.join(DIR, 'afternoon.jpg');
}

module.exports = { sunTimes, slotAt, stillPath };
