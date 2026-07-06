// Page registry + tiny event bus. Loaded before page scripts; app.js drives it.
(function () {
  const registry = new Map();   // name -> {init(el), show()?, inited}
  window.registerPage = (name, page) => registry.set(name, { ...page, inited: false });
  window.AgenticRouter = {
    activate(name) {
      document.querySelectorAll('.page').forEach((s) => s.classList.remove('page--active'));
      document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('tab--active', t.dataset.page === name));
      const section = document.getElementById('page-' + name);
      if (section) section.classList.add('page--active');
      const page = registry.get(name);
      if (page && section) {
        if (!page.inited) {
          page.inited = true;
          try { page.init(section); } catch (e) { console.error('page init failed:', name, e); }
        }
        if (page.show) { try { page.show(); } catch (e) { console.error(e); } }
      }
      window.bus.emit('page', name);
    },
    has: (name) => registry.has(name),
  };

  const listeners = new Map();  // channel -> Set<fn>
  window.bus = {
    on(channel, fn) {
      if (!listeners.has(channel)) listeners.set(channel, new Set());
      listeners.get(channel).add(fn);
      return () => listeners.get(channel).delete(fn);
    },
    emit(channel, payload) {
      (listeners.get(channel) || []).forEach((fn) => { try { fn(payload); } catch (e) { console.error(e); } });
    },
  };
})();
