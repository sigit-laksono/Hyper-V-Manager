// Terapkan mode tema tersimpan sebelum render pertama untuk mencegah kilatan tema.
(function () {
  try {
    const stored = localStorage.getItem('hv-theme-mode');
    const mode =
      stored === 'light' || stored === 'dark'
        ? stored
        : window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches
          ? 'dark'
          : 'light';
    document.documentElement.setAttribute('data-theme', mode);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', mode === 'dark' ? '#0b0d14' : '#f5f7fa');
  } catch (e) {}
})();
