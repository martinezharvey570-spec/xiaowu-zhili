// 性能数学建模工具：基于关键路径法（CPM）、带宽-时延积（BDP）与 Little's Law 评估优化前后各网络档位理论首屏耗时
// 用法：node tools/perf-model.mjs
const profiles = [
  { name: "校园弱网 / Slow 3G", rttMs: 280, downMbps: 1.6 },
  { name: "移动 4G 标准", rttMs: 120, downMbps: 6.0 },
  { name: "宿舍 Wi-Fi / 5G", rttMs: 35, downMbps: 30.0 },
];

// 模型参数（单位：KB gzip/br, ms）
function modelBoot({ rttMs, downMbps }, { cssDiscoveryDelayMs, totalCssKb, appJsKb, extraIconKb, apiRpcs, authHit, earlyPrefetch }) {
  const bytesPerMs = (downMbps * 1024 * 1024) / 8 / 1000 / 1024; // KB/ms
  const htmlMs = rttMs + 28 / bytesPerMs;
  const cssDlMs = cssDiscoveryDelayMs + (totalCssKb + extraIconKb) / bytesPerMs + rttMs * 0.5;
  const jsDlMs = earlyPrefetch
    ? Math.max(cssDlMs, appJsKb / bytesPerMs + rttMs * 0.5)
    : cssDlMs + appJsKb / bytesPerMs;
  const dbRpcCostMs = 28; // 单次 D1 远端 RPC 均值估计
  const apiMs = rttMs + (authHit ? 0 : dbRpcCostMs) + apiRpcs * dbRpcCostMs + 22;
  const totalLoggedIn = earlyPrefetch
    ? Math.max(htmlMs + jsDlMs, htmlMs + apiMs)
    : htmlMs + jsDlMs + apiMs;
  return { htmlMs, cssDlMs, totalLoggedIn };
}

console.log("=== Critical Path Method (CPM) Quantitative Boot Model (Logged-In Cold Visit) ===");
for (const p of profiles) {
  const before = modelBoot(p, { cssDiscoveryDelayMs: 260, totalCssKb: 89.2, appJsKb: 110.1, extraIconKb: 12.7, apiRpcs: 4, authHit: false, earlyPrefetch: false });
  const afterSrc = modelBoot(p, { cssDiscoveryDelayMs: 15, totalCssKb: 89.2, appJsKb: 98.0, extraIconKb: 0, apiRpcs: 1, authHit: true, earlyPrefetch: true });
  const afterDist = modelBoot(p, { cssDiscoveryDelayMs: 15, totalCssKb: 60.5, appJsKb: 98.0, extraIconKb: 0, apiRpcs: 1, authHit: true, earlyPrefetch: true });
  console.log(`\n[${p.name}] RTT=${p.rttMs}ms, BW=${p.downMbps}Mbps`);
  console.log(`  优化前 (串行发现+4×D1 RPC+双图标):   ${Math.round(before.totalLoggedIn)} ms`);
  console.log(`  优化后 (源码直部+D1融合+LRU+预取):   ${Math.round(afterSrc.totalLoggedIn)} ms  (提速 ${((1 - afterSrc.totalLoggedIn / before.totalLoggedIn) * 100).toFixed(1)}%)`);
  console.log(`  优化后 (dist压缩+Brotli+全部优化):   ${Math.round(afterDist.totalLoggedIn)} ms  (提速 ${((1 - afterDist.totalLoggedIn / before.totalLoggedIn) * 100).toFixed(1)}%)`);
}
