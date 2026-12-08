export const wormSvg = (id: string, size = 24) =>
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" aria-hidden="true">` +
    `<mask id="${id}"><rect width="24" height="24" fill="#fff"/><circle cx="19.2" cy="6.6" r="1.15" fill="#000"/></mask>` +
    `<g mask="url(#${id})" fill="currentColor">` +
    `<circle cx="18" cy="8" r="3.9"/><circle cx="12.6" cy="12.2" r="3.2"/><circle cx="7.6" cy="15.6" r="2.8"/><circle cx="4.4" cy="19.4" r="2.1"/>` +
    `</g></svg>`;

export const CHEVRON_DOWN =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 9l7 7 7-7"/></svg>`;

export const CSS = `
/* ───── кнопка в панели ───── */
.wp-fallback-btn{display:flex;align-items:center;justify-content:center;width:48px;height:48px;margin-right:8px;border:0;border-radius:10px;background:#0e0f12;color:#fff;cursor:pointer}
.wp-fallback-btn:hover{background:#1c1e23}

/* ───── фон ───── */
.wp-backdrop{position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;justify-content:center;
  background:rgba(2,8,5,.64);backdrop-filter:blur(7px);-webkit-backdrop-filter:blur(7px);
  user-select:none;-webkit-user-select:none;cursor:default;overflow:hidden;animation:wp-fade .3s ease both}
.wp-backdrop.wp-out{animation:wp-fade-out .45s ease .2s both}
@keyframes wp-fade{from{opacity:0}to{opacity:1}}
@keyframes wp-fade-out{from{opacity:1}to{opacity:0}}
.wp-stage{transform:scale(var(--wp-scale,1));transform-origin:center}

/* ───── телефон ───── */
.wp-phone{position:relative;width:310px;height:570px;box-sizing:border-box;padding:10px;border-radius:46px;will-change:transform;
  background:linear-gradient(145deg,#2d3138,#0d0f13 45%,#1b1e24);
  box-shadow:0 0 0 2px #3b4049,0 0 0 5px #08090b,0 40px 90px rgba(0,0,0,.7),inset 0 0 12px rgba(255,255,255,.08)}
.wp-pull{animation:wp-pull .8s cubic-bezier(.2,.9,.25,1.05) both}
.wp-put{animation:wp-put .6s cubic-bezier(.6,0,.9,.4) both}
@keyframes wp-pull{
  0%{transform:translateY(95vh) rotate(-14deg) scale(.7);opacity:0}
  15%{opacity:1}
  65%{transform:translateY(-14px) rotate(3deg) scale(1.03)}
  82%{transform:translateY(6px) rotate(-1deg) scale(.995)}
  100%{transform:none}}
@keyframes wp-put{
  0%{transform:none}
  25%{transform:translateY(-14px) rotate(2deg)}
  100%{transform:translateY(105vh) rotate(10deg) scale(.75);opacity:.6}}

.wp-btn{position:absolute;width:4px;border-radius:3px;background:#2a2e35;transition:transform .08s,background .08s}
.wp-btn-power{right:-5px;top:140px;height:64px}
.wp-btn-power.press{transform:translateX(-2px);background:#4a515c}
.wp-btn-v1{left:-5px;top:120px;height:40px}
.wp-btn-v2{left:-5px;top:172px;height:40px}

.wp-screen{position:relative;width:100%;height:100%;border-radius:36px;background:#000;overflow:hidden}
.wp-screen-in{position:absolute;inset:0;border-radius:inherit;overflow:hidden}
.wp-screen-in.wp-off{animation:wp-crt-off .5s ease-in both}
@keyframes wp-crt-off{
  0%{transform:scale(1,1);filter:brightness(1)}
  50%{transform:scale(1,.012);filter:brightness(3.5)}
  85%{transform:scale(.03,.012);filter:brightness(6)}
  100%{transform:scale(0,0);filter:brightness(0);opacity:0}}

/* ───── загрузка ───── */
.wp-boot{position:absolute;inset:0;z-index:5;display:flex;align-items:center;justify-content:center;background:#000;transition:opacity .45s ease}
.wp-boot.on{background:radial-gradient(circle at 50% 40%,#14361f,#04100a 72%);animation:wp-crt-on .5s ease-out both}
.wp-boot.on::before{content:"";position:absolute;inset:0;background:#fff;animation:wp-flash .5s ease-out both}
.wp-boot.done{opacity:0;pointer-events:none}
@keyframes wp-crt-on{0%{transform:scale(1,.01);filter:brightness(4)}60%{transform:scale(1,1.02);filter:brightness(1.6)}100%{transform:none;filter:none}}
@keyframes wp-flash{0%{opacity:.9}100%{opacity:0}}
.wp-boot-in{display:flex;flex-direction:column;align-items:center;gap:14px;opacity:0;color:#7CFF6B}
.wp-boot.on .wp-boot-in{animation:wp-logo .7s .35s cubic-bezier(.2,.9,.3,1.3) both}
@keyframes wp-logo{0%{opacity:0;transform:scale(.4)}100%{opacity:1;transform:none}}
.wp-boot-name{font-weight:800;font-size:20px;letter-spacing:.28em;margin-right:-.28em}
.wp-bar{width:120px;height:4px;border-radius:2px;background:rgba(255,255,255,.12);overflow:hidden}
.wp-bar i{display:block;height:100%;width:0;border-radius:2px;background:#7CFF6B}
.wp-boot.on .wp-bar i{animation:wp-load 1s .6s ease-in-out both}
@keyframes wp-load{to{width:100%}}

/* ───── приложение ───── */
.wp-app{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;color:#e9fbe9;
  background:linear-gradient(#0b1a11,#06100a);font-family:var(--font-primary,system-ui,-apple-system,"Segoe UI",sans-serif)}
.wp-notch{flex:none;width:92px;height:24px;margin-top:10px;border-radius:14px;background:#000}
.wp-hud{flex:none;width:270px;margin-top:14px;display:flex;align-items:center;justify-content:space-between}
.wp-stat{display:flex;align-items:center;gap:7px;padding:6px 12px;border-radius:14px;font-size:18px;
  background:rgba(124,255,107,.08);border:1px solid rgba(124,255,107,.18)}
.wp-stat b{min-width:1.3em;text-align:right;font-variant-numeric:tabular-nums}
.wp-stat.pop{animation:wp-pop .3s ease}
@keyframes wp-pop{50%{transform:scale(1.18);background:rgba(124,255,107,.22)}}
.wp-stat.rec b{color:#ffd95e}
.wp-title{font-weight:800;font-size:12px;letter-spacing:.2em;color:#7CFF6B;opacity:.75}

.wp-board{position:relative;flex:none;width:270px;height:270px;margin-top:14px;border-radius:14px;overflow:hidden;
  box-shadow:0 0 0 2px rgba(124,255,107,.25),0 8px 24px rgba(0,0,0,.5)}
.wp-board.shake{animation:wp-shake .4s}
@keyframes wp-shake{20%{transform:translateX(-6px)}40%{transform:translateX(5px)}60%{transform:translateX(-3px)}80%{transform:translateX(2px)}}
.wp-canvas{display:block;width:270px;height:270px}
.wp-msg{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:16px;
  text-align:center;background:rgba(3,12,7,.74);backdrop-filter:blur(2px);opacity:0;pointer-events:none;transition:opacity .2s}
.wp-msg.show{opacity:1}
.wp-msg h3{margin:0;font-size:22px;font-weight:800;color:#7CFF6B}
.wp-msg p{margin:0;font-size:13px;line-height:1.55;color:#cfeccf}
.wp-msg em{font-style:normal;color:#ffd95e;font-weight:700}

.wp-hint{flex:none;margin-top:14px;width:250px;text-align:center;font-size:12px;line-height:1.5;color:rgba(207,236,207,.55)}

.wp-close{flex:none;margin:auto 0 12px;width:68px;height:36px;border:0;border-radius:18px;display:flex;align-items:center;justify-content:center;
  background:rgba(255,255,255,.07);color:#cfeccf;cursor:pointer;transition:background .15s,transform .15s}
.wp-close:hover{background:rgba(255,255,255,.16)}
.wp-close:active{transform:translateY(2px)}
.wp-close:focus-visible{outline:2px solid #7CFF6B;outline-offset:2px}

@media (prefers-reduced-motion:reduce){
  .wp-pull,.wp-put{animation-duration:.01s}
}
`;
