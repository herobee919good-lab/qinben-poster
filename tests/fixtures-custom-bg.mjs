// 按应用内「复制提示词」规则自行生成的风格自定义代码样本。
// 全部使用同步 Canvas 2D API、确定性自实现伪随机、铺满 9:16 画幅，不使用
// Math.random/时间/DOM/网络，也不重新声明 ctx/width/height。
// 测试脚本在每段代码前注入 window.__customBgRuns 计数。

const BASE = `
const makeRng = (seed) => {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
};
const rng = makeRng(20261231);
const base = ctx.createLinearGradient(0, 0, width, height);
base.addColorStop(0, '#e8d9d6');
base.addColorStop(0.45, '#d9e3ee');
base.addColorStop(1, '#c9d7e4');
ctx.fillStyle = base;
ctx.fillRect(0, 0, width, height);
const glow = (x, y, r, inner, outer) => {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, inner);
  g.addColorStop(0.55, outer);
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
};
ctx.save();
ctx.globalCompositeOperation = 'screen';
glow(width * 0.22, height * 0.2, width * 0.62, 'rgba(164, 204, 238, 0.52)', 'rgba(164, 204, 238, 0.14)');
glow(width * 0.8, height * 0.75, width * 0.6, 'rgba(244, 205, 214, 0.42)', 'rgba(244, 205, 214, 0.1)');
glow(width * 0.5, height * 0.42, width * 0.5, 'rgba(255, 232, 178, 0.38)', 'rgba(255, 232, 178, 0.08)');
ctx.restore();
ctx.save();
ctx.strokeStyle = 'rgba(255, 226, 166, 0.24)';
ctx.lineWidth = 1.2;
for (let i = 0; i < 9; i += 1) {
  ctx.beginPath();
  ctx.arc(width * 0.5, height * 0.46, Math.min(width, height) * (0.22 + i * 0.035), Math.PI * (1.08 + i * 0.01), Math.PI * (1.92 - i * 0.01));
  ctx.stroke();
}
ctx.restore();
`;

const GRAIN = `
// 细腻颗粒：整幅 getImageData + 逐像素伪随机（约 256 万像素）
const grain = ctx.getImageData(0, 0, width, height);
const grainData = grain.data;
for (let index = 0; index < grainData.length; index += 4) {
  const noise = (rng() - 0.5) * 18;
  const red = grainData[index] + noise;
  const green = grainData[index + 1] + noise;
  const blue = grainData[index + 2] + noise;
  grainData[index] = red < 0 ? 0 : (red > 255 ? 255 : red);
  grainData[index + 1] = green < 0 ? 0 : (green > 255 ? 255 : green);
  grainData[index + 2] = blue < 0 ? 0 : (blue > 255 ? 255 : blue);
}
ctx.putImageData(grain, 0, 0);
`;

const PATTERN_GRAIN = `
// 按优化后的提示词生成：用 128×128 离屏小画布 + createPattern 铺满颗粒，
// 不做 1200×2133 全幅逐像素读写。
const tile = document.createElement('canvas');
tile.width = 128;
tile.height = 128;
const tileCtx = tile.getContext('2d');
const tileData = tileCtx.createImageData(128, 128);
const tilePixels = tileData.data;
for (let index = 0; index < tilePixels.length; index += 4) {
  const value = 128 + Math.floor((rng() - 0.5) * 80);
  tilePixels[index] = value;
  tilePixels[index + 1] = value;
  tilePixels[index + 2] = value;
  tilePixels[index + 3] = 255;
}
tileCtx.putImageData(tileData, 0, 0);
const tilePattern = ctx.createPattern(tile, 'repeat');
ctx.save();
ctx.globalCompositeOperation = 'overlay';
ctx.globalAlpha = 0.18;
ctx.fillStyle = tilePattern;
ctx.fillRect(0, 0, width, height);
ctx.restore();
`;

const HEAVY_DECOR = `
// 暗夜植物金线：密集 Path2D 贝塞尔描边与径向珠光（无逐像素循环）
ctx.save();
for (let i = 0; i < 220; i += 1) {
  const x = (i * 197.3) % width;
  const y = (i * 311.7) % height;
  const size = 26 + (i % 9) * 7;
  const rot = i * 0.37;
  const cos = Math.cos(rot);
  const sin = Math.sin(rot);
  const path = new Path2D();
  path.moveTo(x, y);
  path.bezierCurveTo(
    x + cos * size, y + sin * size,
    x - sin * size * 1.4, y + cos * size * 1.4,
    x + cos * size * 2.2, y + sin * size * 2.2
  );
  ctx.strokeStyle = i % 3 === 0 ? 'rgba(255, 238, 190, 0.42)' : 'rgba(190, 150, 86, 0.3)';
  ctx.lineWidth = 0.7 + (i % 4) * 0.35;
  ctx.stroke(path);
  if (i % 5 === 0) {
    const pearl = ctx.createRadialGradient(x, y, 0, x, y, size);
    pearl.addColorStop(0, 'rgba(255, 246, 214, 0.5)');
    pearl.addColorStop(1, 'rgba(255, 246, 214, 0)');
    ctx.fillStyle = pearl;
    ctx.beginPath();
    ctx.arc(x, y, size, 0, Math.PI * 2);
    ctx.fill();
  }
}
ctx.restore();
`;

export function createCustomBackgroundFixtures() {
  return [
    {
      id: 'ai-default',
      label: 'AI 默认风格：粉蓝柔光 + 香槟金微光 + 细腻颗粒',
      code: `${BASE}${GRAIN}`
    },
    {
      id: 'ai-soft',
      label: 'AI 轻量变体：极简雾面渐变（无整图颗粒）',
      code: BASE
    },
    {
      id: 'ai-vector',
      label: 'AI 装饰变体：暗夜植物金线（密集矢量描边）',
      code: `${BASE}${HEAVY_DECOR}`
    },
    {
      id: 'ai-heavy',
      label: 'AI 重度变体：整图颗粒 + 密集金线装饰',
      code: `${BASE}${HEAVY_DECOR}${GRAIN}`
    },
    {
      id: 'ai-optimized-default',
      label: '按优化提示词生成：小尺寸噪点纹理 createPattern + 粉蓝柔光/香槟金微光',
      code: `${BASE}${PATTERN_GRAIN}`
    }
  ];
}
