export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&', '<': '<', '>': '>', '"': '"', "'": '&#39;' })[c]);
export const naira = (kobo) => '₦' + Math.floor(kobo / 100).toLocaleString('en-NG');
export const CATEGORIES = ['Classroom supplies', 'Books', 'Technology', 'Furniture', 'Pupil welfare', 'Teacher support'];
export const STATES = 'Abia,Adamawa,Akwa Ibom,Anambra,Bauchi,Bayelsa,Benue,Borno,Cross River,Delta,Ebonyi,Edo,Ekiti,Enugu,FCT,Gombe,Imo,Jigawa,Kaduna,Kano,Katsina,Kebbi,Kogi,Kwara,Lagos,Nasarawa,Niger,Ogun,Ondo,Osun,Oyo,Plateau,Rivers,Sokoto,Taraba,Yobe,Zamfara'.split(',');

export const layout = ({ title, body, session, demo }) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)} · ChalkWish</title>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Atkinson+Hyperlegible:wght@400;700&family=Bricolage+Grotesque:opsz,wght@12..96,600;12..96,800&display=swap">
<link rel="stylesheet" href="/style.css"></head>
<body>
${demo ? '<p class="demo">Demo mode: no real money moves.</p>' : ''}
<header><a class="logo" href="/">Chalk<span>Wish</span></a>
<nav>${session.teacher ? '<a href="/me">My wishes</a><a class="btn small" href="/wishes/new">Post a wish</a>' : '<a href="/login">Teacher log in</a><a class="btn small" href="/signup">I’m a teacher</a>'}</nav></header>
<main>${body}</main>
<footer><p>ChalkWish takes 0% of gifts. Payment processor charges are deducted by Paystack. Gifts go to the teacher’s bank account and are not tax-deductible.</p>
<p><a href="/rules">Rules and privacy</a></p></footer>
</body></html>`;

export const progress = (w) => {
  const pct = Math.min(100, Math.floor((w.raised / w.goal) * 100));
  return `<div class="meter" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}" aria-label="Amount raised"><i style="width:${pct}%"></i></div>
<p class="sum"><strong>${naira(w.raised)}</strong> of ${naira(w.goal)}${w.raised >= w.goal ? ' <em>Granted!</em>' : ''}</p>`;
};

export const card = (w) => `<li class="card">
<video src="/media/${w.id}" preload="metadata" muted playsinline aria-hidden="true"></video>
<div><p class="tag">${esc(w.category)} · ${esc(w.state)}</p>
<h3><a href="/wishes/${w.id}">${esc(w.title)}</a></h3>
<p>${esc(w.teacher)}, ${esc(w.school)}</p>${progress(w)}</div></li>`;

export const field = (label, name, attrs = '', hint = '') =>
  `<label for="${name}">${label}</label>${hint ? `<small>${hint}</small>` : ''}<input id="${name}" name="${name}" ${attrs}>`;
export const select = (label, name, options) =>
  `<label for="${name}">${label}</label><select id="${name}" name="${name}" required><option value="">Choose…</option>${options
    .map(([v, t]) => `<option value="${esc(v)}">${esc(t)}</option>`).join('')}</select>`;
export const form = (req, action, inner, button, multipart = false) =>
  `<form method="post" action="${action}"${multipart ? ' enctype="multipart/form-data"' : ''}><input type="hidden" name="_csrf" value="${req.session.csrf}">${inner}<button class="btn">${button}</button></form>`;
