// Animação do caminhão no botão de finalizar pedido.
// Uso: const anim = truckStart(botao); await anim.min; await anim.success();  |  anim.stop() para cancelar
const DUR = 4400;
export function truckStart(btn) {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const scene = document.createElement('div');
  scene.className = 'tk-scene' + (reduce ? '' : ' tk-run');
  scene.setAttribute('role', 'status'); scene.setAttribute('aria-label', 'Enviando seu pedido');
  scene.style.height = (btn.offsetHeight || 52) + 'px';
  scene.innerHTML = '<span class="tk-road"></span><span class="tk-box"></span>'
    + '<span class="tk-truck"><span class="tk-trailer"><span class="tk-door t"></span><span class="tk-door b"></span></span>'
    + '<span class="tk-cab"><span class="tk-glass"></span><span class="tk-light"></span></span><span class="tk-beam"></span></span>'
    + '<span class="tk-final">Pedido realizado <svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="#7fd99a" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>';
  btn.after(scene); btn.classList.add('tk-hide');
  let fim = false;
  return {
    min: new Promise(r => setTimeout(r, reduce ? 0 : DUR)),          // tempo mínimo da animação
    stop() { if (fim) return; fim = true; scene.remove(); btn.classList.remove('tk-hide'); },
    async success() { scene.classList.remove('tk-run'); scene.classList.add('tk-end'); await new Promise(r => setTimeout(r, 1100)); },
  };
}
