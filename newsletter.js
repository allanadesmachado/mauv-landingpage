/* MAUV — newsletter sign-up and unsubscribe (talks to the Supabase edge function). */
(function () {
  var API = window.MAUV_NEWSLETTER;
  if (!API) return;

  function say(el, text, kind) { el.textContent = text; el.dataset.kind = kind || ''; }

  document.querySelectorAll('[data-newsletter]').forEach(function (form) {
    var status = form.querySelector('.nl-status');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      var email = form.email.value.trim();
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { say(status, 'Please enter a valid email address.', 'error'); form.email.focus(); return; }
      form.setAttribute('aria-busy', 'true');
      say(status, 'Sending…');
      fetch(API + '/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email, website: form.website.value, source: location.pathname })
      }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (res) {
          if (res.ok) { form.reset(); say(status, res.d.message || 'Almost there: check your inbox to confirm.'); }
          else say(status, res.d.error || 'Something went wrong. Please try again.', 'error');
        })
        .catch(function () { say(status, 'Could not reach the server. Please try again in a moment.', 'error'); })
        .finally(function () { form.removeAttribute('aria-busy'); });
    });
  });

  var unsub = document.querySelector('[data-unsubscribe]');
  if (unsub) {
    var token = new URLSearchParams(location.search).get('token');
    var st = unsub.querySelector('.nl-status');
    if (!token) { say(st, 'This link is missing its code. Use the unsubscribe link from one of our emails.', 'error'); unsub.querySelector('button').disabled = true; }
    unsub.addEventListener('submit', function (e) {
      e.preventDefault();
      say(st, 'Working…');
      fetch(API + '/unsubscribe', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token }) })
        .then(function (r) { return r.json().catch(function () { return {}; }).then(function (d) { return { ok: r.ok, d: d }; }); })
        .then(function (res) {
          if (res.ok) { unsub.querySelector('button').remove(); say(st, 'Done. You will not receive any more emails from us.'); }
          else say(st, res.d.error || 'That link is not valid anymore.', 'error');
        })
        .catch(function () { say(st, 'Could not reach the server. Please try again.', 'error'); });
    });
  }
})();
