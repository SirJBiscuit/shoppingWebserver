/**
 * stepperInputs — auto-decorates every <input type="number"> in the app
 * with Listzy's custom 3D steppers (.num3d-btn) since the native browser
 * spinner arrows are hidden globally in controls3d.css.
 *
 * A MutationObserver keeps up with React mounting new inputs; wrappers
 * whose input was unmounted get pruned. Opt out per input with
 * data-native or data-num3d="off".
 */

const SVG_UP = '<svg viewBox="0 0 10 6"><path d="M1 5l4-4 4 4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const SVG_DOWN = '<svg viewBox="0 0 10 6"><path d="M1 1l4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>';

const setNativeValue = (input, value) => {
  const proto = Object.getPrototypeOf(input);
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
    || Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
};

const step = (input, dir) => {
  if (input.disabled || input.readOnly) return;
  const stepSize = Number(input.step) || 1;
  const cur = input.value === '' ? (Number(input.min) || 0) : Number(input.value);
  let next = cur + dir * stepSize;
  const min = input.min === '' ? -Infinity : Number(input.min);
  const max = input.max === '' ? Infinity : Number(input.max);
  next = Math.min(max, Math.max(min, next));
  const decimals = (String(input.step).split('.')[1] || '').length;
  setNativeValue(input, decimals ? next.toFixed(decimals) : String(next));
};

const makeBtn = (dir, input) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.tabIndex = -1;
  btn.className = `num3d-btn num3d-${dir > 0 ? 'up' : 'down'}`;
  btn.setAttribute('aria-label', dir > 0 ? 'Increase' : 'Decrease');
  btn.innerHTML = dir > 0 ? SVG_UP : SVG_DOWN;
  btn.addEventListener('click', (e) => { e.preventDefault(); step(input, dir); });
  return btn;
};

const decorate = (input) => {
  if (input.type !== 'number' || input.dataset.num3d || input.hasAttribute('data-native')) return;
  if (input.closest('.num3d-wrap')) { input.dataset.num3d = '1'; return; }

  const cs = getComputedStyle(input);
  const wrap = document.createElement('span');
  wrap.className = 'num3d-wrap';
  wrap.dataset.num3dWrap = '1';
  if (Number(cs.flexGrow) > 0) wrap.style.flex = cs.flex;
  else if (cs.width !== 'auto' && cs.display !== 'block') wrap.style.width = cs.width;
  else wrap.style.width = '100%';

  input.parentNode.insertBefore(wrap, input);
  wrap.appendChild(input);

  const box = document.createElement('span');
  box.className = 'num3d-steppers';
  box.appendChild(makeBtn(1, input));
  box.appendChild(makeBtn(-1, input));
  wrap.appendChild(box);
  input.dataset.num3d = '1';
};

const scan = (root = document) => {
  root.querySelectorAll?.('input[type="number"]').forEach(decorate);
  // Prune wrappers whose input React unmounted
  root.querySelectorAll?.('.num3d-wrap').forEach((w) => {
    if (!w.querySelector('input[type="number"]')) w.remove();
  });
};

export const startStepperInputs = () => {
  scan();
  const observer = new MutationObserver((muts) => {
    for (const m of muts) {
      m.addedNodes.forEach((n) => {
        if (n.nodeType !== 1) return;
        if (n.matches?.('input[type="number"]')) decorate(n);
        else scan(n);
      });
      m.removedNodes.forEach((n) => {
        if (n.nodeType === 1 && n.parentElement?.classList?.contains('num3d-wrap') && !n.parentElement.querySelector('input')) {
          n.parentElement.remove();
        }
      });
    }
  });
  observer.observe(document.body, { childList: true, subtree: true });
};

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', startStepperInputs, { once: true });
} else {
  startStepperInputs();
}
