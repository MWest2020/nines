// worldofnines.com: the menu button on small screens, the career coach's blinking choice and the
// hero terminal that types out real quests (web/hero.json). No network, no storage, no cookies.
// Loaded in <head> without defer, so the page knows at once that JavaScript runs.

(function () {
  'use strict';
  document.documentElement.classList.add('js');
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function ready(fn) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', fn);
    else fn();
  }

  function menu() {
    var btn = document.querySelector('.menu-btn');
    var nav = document.getElementById('site-nav');
    if (!btn || !nav) return;
    btn.addEventListener('click', function () {
      var open = btn.getAttribute('aria-expanded') !== 'true';
      btn.setAttribute('aria-expanded', String(open));
      nav.classList.toggle('is-open', open);
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && nav.classList.contains('is-open')) {
        btn.setAttribute('aria-expanded', 'false');
        nav.classList.remove('is-open');
        btn.focus();
      }
    });
  }

  // the hero's Pause button stops all of its motion: the terminal, the chooser and the carets
  var motion = { paused: false };

  function chooser() {
    var items = document.querySelectorAll('[data-chooser] li');
    if (items.length < 2 || reduced) return;
    var i = 0;
    setInterval(function () {
      if (document.hidden || motion.paused) return;
      items[i].classList.remove('is-on');
      i = (i + 1) % items.length;
      items[i].classList.add('is-on');
    }, 2600);
  }

  function terminal() {
    var screen = document.querySelector('[data-screen]');
    var host = document.querySelector('[data-host]');
    var pause = document.querySelector('[data-pause]');
    var dataEl = document.getElementById('hero-data');
    if (!screen || !dataEl || reduced) return; // reduced motion: the first quest stays, typed out
    var data = JSON.parse(dataEl.textContent);
    var scenes = data.scenes;
    var paused = false;
    var visible = true;
    var tabVisible = !document.hidden;
    var inView = true;
    var armed = false; // the first quest stays on screen for a while before the next is typed
    var timer = null;
    var queue = [];

    function line(cls, text) {
      var el = document.createElement('span');
      if (cls) el.className = cls;
      if (text) el.textContent = text;
      screen.appendChild(el);
      while (screen.childNodes.length > 60) screen.removeChild(screen.firstChild);
      return el;
    }

    // a queue of small actions, run one after another with a delay each
    function plan(scene) {
      var q = [];
      q.push([0, function () { screen.textContent = ''; if (host) host.textContent = scene.host; }]);
      q.push([250, function () { line('t-brief', '# ' + scene.brief); }]);
      scene.steps.forEach(function (st) {
        var row, cmd, cursor;
        q.push([700, function () {
          row = line('', '');
          var p = document.createElement('span');
          p.className = 't-prompt';
          p.textContent = 'dev@' + scene.host + ':~$ ';
          cmd = document.createElement('span');
          cmd.className = 't-cmd';
          cursor = document.createElement('span');
          cursor.className = 't-cursor';
          row.appendChild(p);
          row.appendChild(cmd);
          row.appendChild(cursor);
        }]);
        for (var k = 1; k <= st.cmd.length; k++) {
          (function (n) {
            q.push([38 + Math.round(Math.random() * 46), function () { cmd.textContent = st.cmd.slice(0, n); }]);
          })(k);
        }
        q.push([380, function () { if (cursor.parentNode) cursor.parentNode.removeChild(cursor); }]);
        if (st.note) q.push([500, function () { line('t-note', st.note); }]);
        st.out.forEach(function (l) {
          q.push([45, function () { line('t-out', l); }]);
        });
      });
      q.push([800, function () { line('t-done', scene.done); }]);
      q.push([3200, function () {}]);
      return q;
    }

    var n = 1; // the first quest is already on screen, typed out by the server
    var pending = null;
    function step() {
      timer = null;
      if (paused || !visible) return;
      if (queue.length === 0) {
        queue = plan(scenes[n % scenes.length]);
        n++;
      }
      pending = queue.shift();
      timer = setTimeout(function () {
        var action = pending;
        pending = null;
        action[1]();
        step();
      }, pending[0]);
    }
    function kick() {
      if (armed && !timer && !paused && visible) step();
    }
    function halt() {
      if (!timer) return;
      clearTimeout(timer);
      timer = null;
      if (pending) queue.unshift(pending); // nothing is skipped
      pending = null;
    }

    if (pause) {
      pause.hidden = false;
      pause.addEventListener('click', function () {
        paused = !paused;
        motion.paused = paused;
        pause.textContent = paused ? data.labels.play : data.labels.pause;
        document.documentElement.classList.toggle('is-paused', paused);
        if (paused) halt();
        else kick();
      });
    }
    if ('IntersectionObserver' in window) {
      new IntersectionObserver(function (entries) {
        inView = entries[0].isIntersecting;
        visible = inView && tabVisible;
        if (visible) kick();
        else halt();
      }).observe(screen);
    }
    document.addEventListener('visibilitychange', function () {
      tabVisible = !document.hidden;
      visible = inView && tabVisible;
      if (visible) kick();
      else halt();
    });
    // let the first quest be read, then type the next one
    setTimeout(function () {
      armed = true;
      kick();
    }, 5000);
  }

  ready(function () {
    menu();
    chooser();
    terminal();
  });
})();
