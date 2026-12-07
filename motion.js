/* MAUV — movimento: revelação ao rolar, parallax e botões magnéticos.
   Tudo é desligado quando o sistema pede menos movimento. */
(function () {
  var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;

  // 1. Revelação ao rolar (com atraso escalonado nos grupos)
  var targets = [];
  document.querySelectorAll('[data-reveal]').forEach(function (el) { targets.push(el); });
  document.querySelectorAll('[data-reveal-group]').forEach(function (g) {
    Array.prototype.forEach.call(g.children, function (el, i) { el.style.setProperty('--k', i); targets.push(el); });
  });
  if (reduce || !('IntersectionObserver' in window)) {
    targets.forEach(function (el) { el.classList.add('in'); });
  } else {
    // repete sempre: entra ao aparecer, sai ao deixar a tela (para baixo ou para cima)
    var io = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        var el = e.target;
        if (e.intersectionRatio >= 0.12) {
          el.classList.add('in');
        } else if (!e.isIntersecting) {
          el.classList.remove('in');
          // saiu por cima -> ao voltar, entra vindo de cima
          el.classList.toggle('from-top', e.boundingClientRect.top < 0);
        }
      });
    }, { rootMargin: '0px 0px -8% 0px', threshold: [0, 0.12] });
    targets.forEach(function (el) { io.observe(el); });

    // topo: reapresenta a entrada do título quando a pessoa volta ao início
    var top = document.querySelector('.top');
    if (top) {
      new IntersectionObserver(function (entries) {
        top.classList.toggle('off', !entries[0].isIntersecting);
      }).observe(top);
    }
  }
  if (reduce) return;

  // 2. Parallax do fundo: segue o mouse (desktop) e a rolagem
  var bg = document.querySelector('.hero-bg');
  if (bg) {
    bg.querySelectorAll('[data-depth]').forEach(function (el) { el.style.setProperty('--d', el.dataset.depth / 100); });
    var tx = 0, ty = 0, cx = 0, cy = 0, sy = 0, raf = null;
    function tick() {
      cx += (tx - cx) * 0.08; cy += (ty - cy) * 0.08;
      bg.style.setProperty('--px', cx.toFixed(2));
      bg.style.setProperty('--py', (cy + sy).toFixed(2));
      raf = (Math.abs(tx - cx) > 0.05 || Math.abs(ty - cy) > 0.05) ? requestAnimationFrame(tick) : null;
    }
    function kick() { if (!raf) raf = requestAnimationFrame(tick); }
    if (finePointer) {
      window.addEventListener('pointermove', function (e) {
        tx = (e.clientX / innerWidth - 0.5) * 60;
        ty = (e.clientY / innerHeight - 0.5) * 60;
        kick();
      }, { passive: true });
    }
    window.addEventListener('scroll', function () {
      if (scrollY > innerHeight * 1.2) return;
      sy = scrollY * 0.6; kick();
    }, { passive: true });
  }

  if (!finePointer) return;

  // 3. Botões magnéticos
  document.querySelectorAll('.magnetic').forEach(function (b) {
    b.addEventListener('pointermove', function (e) {
      var r = b.getBoundingClientRect();
      var x = e.clientX - r.left - r.width / 2, y = e.clientY - r.top - r.height / 2;
      b.style.transform = 'translate(' + x * 0.25 + 'px,' + y * 0.35 + 'px)';
    });
    b.addEventListener('pointerleave', function () { b.style.transform = ''; });
  });

  // 4. Luz que segue o cursor nos pilares
  document.querySelectorAll('.pillars li').forEach(function (li) {
    li.addEventListener('pointermove', function (e) {
      var r = li.getBoundingClientRect();
      li.style.setProperty('--mx', (e.clientX - r.left + 16) + 'px');
      li.style.setProperty('--my', (e.clientY - r.top) + 'px');
    });
  });
})();
