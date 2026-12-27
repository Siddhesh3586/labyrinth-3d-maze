'use strict';
/* Labyrinth3D motion layer — torch-flicker entrance + stone tablet settle.
   No-op without GSAP or with reduced motion; never hides content. */
(function () {
  if (typeof window === 'undefined' || !window.gsap) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const gsap = window.gsap;
  if (window.ScrollTrigger) gsap.registerPlugin(window.ScrollTrigger);

  /* header rises like a gate stone */
  gsap.from('.brand', { y: -18, opacity: 0, duration: 0.9, ease: 'power3.out' });
  gsap.from('.stats-strip div', {
    y: 16, opacity: 0, duration: 0.7, stagger: 0.1, delay: 0.15, ease: 'back.out(1.6)'
  });

  /* the stage tablet settles with a torch-flicker glow pulse */
  gsap.from('.stage-tablet', { y: 34, opacity: 0, duration: 1, ease: 'power3.out', delay: 0.1 });
  gsap.fromTo('.stage-tablet',
    { boxShadow: '0 0 0 rgba(232,163,61,0)' },
    { boxShadow: '0 0 54px rgba(232,163,61,0.28)', duration: 0.55, delay: 0.7, yoyo: true, repeat: 3, ease: 'sine.inOut' });
  gsap.from('.control-bar .btn', {
    y: 14, opacity: 0, duration: 0.55, stagger: 0.06, delay: 0.45, ease: 'back.out(1.8)'
  });

  /* side tablets chisel in on scroll */
  if (window.ScrollTrigger) {
    gsap.utils.toArray('.setup, .howto').forEach((el, i) => {
      gsap.from(el, {
        y: 40, opacity: 0, rotateX: 4, transformOrigin: '50% 100%',
        duration: 0.9, ease: 'power3.out',
        scrollTrigger: { trigger: el, start: 'top 88%' },
        delay: i * 0.08
      });
    });
  }
})();
