Here is the complete, runnable **Personal Bookmark & Reading-List Manager** built with **HTML, CSS, vanilla JavaScript, Node/Express, and MongoDB (Mongoose)**. Every file needed to boot it locally is included below.

### Project Layout

```text
bookmark-manager/
├── package.json
├── .env.example
├── server/
│   ├── config/db.js
│   ├── controllers/bookmarkController.js
│   ├── middleware/errorHandler.js
│   ├── models/Bookmark.js
│   ├── routes/bookmarkRoutes.js
│   └── server.js
└── public/
    ├── index.html
    ├── css/styles.css
    └── js/app.js

```

---

### 1. Root Configuration

#### `package.json`

```json
{
  "name": "bookmark-manager",
  "version": "1.0.0",
  "description": "Personal Bookmark & Reading-List Manager with HTML, CSS, JS, Express, and MongoDB",
  "main": "server/server.js",
  "scripts": {
    "start": "node server/server.js",
    "dev": "node --watch server/server.js"
  },
  "dependencies": {
    "dotenv": "^16.4.7",
    "express": "^4.21.2",
    "mongoose": "^8.9.5"
  }
}

```

#### `.env.example`

```env
PORT=4000
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27017/bookmark_manager

```

---

### 2. Backend (Express + Mongoose)

#### `server/config/db.js`

```js
const mongoose = require('mongoose');

async function connectDB(mongoUri) {
  if (!mongoUri) {
    throw new Error('MONGODB_URI is required');
  }

  mongoose.set('strictQuery', true);
  await mongoose.connect(mongoUri);
  console.log('Connected to MongoDB');
}

module.exports = { connectDB };

```

#### `server/models/Bookmark.js`

```js
const mongoose = require('mongoose');

function isValidHttpUrl(value) {
  try {
    const parsed = new URL(value);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

const bookmarkSchema = new mongoose.Schema(
  {
    url: {
      type: String,
      required: [true, 'URL is required'],
      trim: true,
      maxlength: [2048, 'URL is too long'],
      validate: {
        validator: isValidHttpUrl,
        message: 'URL must start with http:// or https://'
      }
    },
    title: {
      type: String,
      required: [true, 'Title is required'],
      trim: true,
      minlength: [1, 'Title cannot be empty'],
      maxlength: [200, 'Title must be 200 characters or fewer']
    },
    tags: {
      type: [String],
      default: [],
      set: (tags) => {
        if (!Array.isArray(tags)) return [];
        const normalized = tags
          .map((t) => String(t).trim().toLowerCase())
          .filter(Boolean)
          .slice(0, 15);
        return [...new Set(normalized)];
      }
    },
    notes: {
      type: String,
      trim: true,
      maxlength: [2000, 'Notes must be 2000 characters or fewer'],
      default: ''
    },
    isRead: {
      type: Boolean,
      default: false
    }
  },
  {
    timestamps: true
  }
);

bookmarkSchema.index({ title: 'text', notes: 'text', tags: 'text' });
bookmarkSchema.index({ isRead: 1, createdAt: -1 });
bookmarkSchema.index({ tags: 1 });

module.exports = mongoose.model('Bookmark', bookmarkSchema);

```

#### `server/middleware/errorHandler.js`

```js
function notFoundHandler(req, res) {
  res.status(404).json({
    error: {
      code: 'NOT_FOUND',
      message: `Route ${req.method} ${req.originalUrl} not found`
    }
  });
}

function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  if (err.name === 'CastError') {
    return res.status(400).json({
      error: {
        code: 'INVALID_ID',
        message: 'Invalid resource ID format'
      }
    });
  }

  if (err.name === 'ValidationError') {
    const details = Object.values(err.errors).map((e) => ({
      field: e.path,
      message: e.message
    }));
    return res.status(400).json({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Validation failed',
        details
      }
    });
  }

  const status = err.statusCode || 500;
  const code = err.code || 'INTERNAL_SERVER_ERROR';
  const message =
    status >= 500 && process.env.NODE_ENV === 'production'
      ? 'An unexpected error occurred'
      : err.message || 'An unexpected error occurred';

  return res.status(status).json({
    error: { code, message }
  });
}

module.exports = { notFoundHandler, errorHandler };

```

#### `server/controllers/bookmarkController.js`

```js
const Bookmark = require('../models/Bookmark');

function normalizeTagsInput(rawTags) {
  if (Array.isArray(rawTags)) return rawTags;
  if (typeof rawTags === 'string') {
    return rawTags.split(',').map((t) => t.trim()).filter(Boolean);
  }
  return [];
}

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function listBookmarks(req, res, next) {
  try {
    const { q = '', tag = '', status = 'all' } = req.query;
    const filter = {};

    if (status === 'read') filter.isRead = true;
    if (status === 'unread') filter.isRead = false;

    if (typeof tag === 'string' && tag.trim()) {
      filter.tags = tag.trim().toLowerCase();
    }

    if (typeof q === 'string' && q.trim()) {
      const safe = new RegExp(escapeRegex(q.trim()), 'i');
      filter.$or = [{ title: safe }, { notes: safe }, { tags: safe }, { url: safe }];
    }

    const [bookmarks, allTags, counts] = await Promise.all([
      Bookmark.find(filter).sort({ createdAt: -1 }).lean(),
      Bookmark.distinct('tags'),
      Bookmark.aggregate([
        {
          $group: {
            _id: null,
            total: { $sum: 1 },
            unread: { $sum: { $cond: [{ $eq: ['$isRead', false] }, 1, 0] } },
            read: { $sum: { $cond: [{ $eq: ['$isRead', true] }, 1, 0] } }
          }
        }
      ])
    ]);

    const summary = counts[0] || { total: 0, unread: 0, read: 0 };

    res.json({
      data: bookmarks,
      meta: {
        count: bookmarks.length,
        total: summary.total,
        unread: summary.unread,
        read: summary.read,
        tags: allTags.sort()
      }
    });
  } catch (err) {
    next(err);
  }
}

async function createBookmark(req, res, next) {
  try {
    const { url, title, tags, notes, isRead } = req.body;

    const bookmark = await Bookmark.create({
      url,
      title,
      tags: normalizeTagsInput(tags),
      notes,
      isRead: Boolean(isRead)
    });

    res.status(201).json({ data: bookmark });
  } catch (err) {
    next(err);
  }
}

async function updateBookmark(req, res, next) {
  try {
    const { id } = req.params;
    const updates = {};

    if (req.body.url !== undefined) updates.url = req.body.url;
    if (req.body.title !== undefined) updates.title = req.body.title;
    if (req.body.notes !== undefined) updates.notes = req.body.notes;
    if (req.body.isRead !== undefined) updates.isRead = Boolean(req.body.isRead);
    if (req.body.tags !== undefined) updates.tags = normalizeTagsInput(req.body.tags);

    const bookmark = await Bookmark.findByIdAndUpdate(id, updates, {
      new: true,
      runValidators: true
    });

    if (!bookmark) {
      return res.status(404).json({
        error: { code: 'NOT_FOUND', message: 'Bookmark not found' }
      });
    }

    res.json({ data: bookmark });
  } catch (err) {
    next(err);
  }
}

async function deleteBookmark(req, res, next) {
  try {
    const { id } = req.params;
    const deleted = await Bookmark.findByIdAndDelete(id);

    if (!deleted) {
      return res.status(404).json({
        error: { code: 'NOT_FOUND', message: 'Bookmark not found' }
      });
    }

    res.status(200).json({ data: { id: deleted._id, deleted: true } });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  listBookmarks,
  createBookmark,
  updateBookmark,
  deleteBookmark
};

```

#### `server/routes/bookmarkRoutes.js`

```js
const express = require('express');
const {
  listBookmarks,
  createBookmark,
  updateBookmark,
  deleteBookmark
} = require('../controllers/bookmarkController');

const router = express.Router();

router.get('/', listBookmarks);
router.post('/', createBookmark);
router.patch('/:id', updateBookmark);
router.delete('/:id', deleteBookmark);

module.exports = router;

```

#### `server/server.js`

```js
require('dotenv').config();
const path = require('path');
const express = require('express');
const { connectDB } = require('./config/db');
const bookmarkRoutes = require('./routes/bookmarkRoutes');
const { notFoundHandler, errorHandler } = require('./middleware/errorHandler');

const PORT = Number(process.env.PORT) || 4000;
const MONGODB_URI = process.env.MONGODB_URI;

const app = express();

app.disable('x-powered-by');
app.use(express.json({ limit: '64kb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

app.get('/healthz', (req, res) => {
  res.json({ status: 'ok' });
});

app.use('/api/bookmarks', bookmarkRoutes);

app.use(notFoundHandler);
app.use(errorHandler);

async function start() {
  try {
    await connectDB(MONGODB_URI);
    const server = app.listen(PORT, () => {
      console.log(`Server running at http://localhost:${PORT}`);
    });

    const shutdown = async (signal) => {
      console.log(`${signal} received; shutting down gracefully`);
      server.close(async () => {
        const mongoose = require('mongoose');
        await mongoose.connection.close();
        process.exit(0);
      });
    };

    process.on('SIGTERM', () => shutdown('SIGTERM'));
    process.on('SIGINT', () => shutdown('SIGINT'));
  } catch (err) {
    console.error('Failed to start server:', err.message);
    process.exit(1);
  }
}

start();

```

---

### 3. Frontend (HTML, CSS, Vanilla JS)

#### `public/index.html`

```html
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Reading List &amp; Bookmark Manager</title>
  <link rel="stylesheet" href="/css/styles.css" />
</head>
<body>
  <header class="topbar">
    <div class="container topbar-inner">
      <div>
        <h1>Reading List</h1>
        <p class="subtitle">Bookmarks, tags, and study links backed by Express &amp; MongoDB</p>
      </div>
      <div class="stats" aria-live="polite">
        <span class="stat-pill" id="statTotal">Total: 0</span>
        <span class="stat-pill" id="statUnread">Unread: 0</span>
        <span class="stat-pill" id="statRead">Read: 0</span>
      </div>
    </div>
  </header>

  <main class="container layout">
    <section class="panel" aria-labelledby="formHeading">
      <h2 id="formHeading">Add Bookmark</h2>
      <form id="bookmarkForm" novalidate>
        <div class="field">
          <label for="titleInput">Title</label>
          <input id="titleInput" name="title" type="text" required maxlength="200" placeholder="MDN Fetch API Guide" />
        </div>

        <div class="field">
          <label for="urlInput">URL</label>
          <input id="urlInput" name="url" type="url" required placeholder="https://developer.mozilla.org/..." />
        </div>

        <div class="field">
          <label for="tagsInput">Tags (comma-separated)</label>
          <input id="tagsInput" name="tags" type="text" placeholder="js, networking, docs" />
        </div>

        <div class="field">
          <label for="notesInput">Notes</label>
          <textarea id="notesInput" name="notes" rows="3" maxlength="2000" placeholder="Key takeaways or chapter references"></textarea>
        </div>

        <label class="checkbox-row">
          <input id="isReadInput" name="isRead" type="checkbox" />
          <span>Mark as already read</span>
        </label>

        <div class="form-actions">
          <button type="submit" class="btn btn-primary" id="submitBtn">Save Bookmark</button>
          <button type="button" class="btn btn-secondary hidden" id="cancelEditBtn">Cancel Edit</button>
        </div>
      </form>
    </section>

    <section class="results-area" aria-labelledby="listHeading">
      <div class="toolbar">
        <h2 id="listHeading">Saved Links</h2>
        <div class="filters">
          <input id="searchInput" type="search" placeholder="Search title, notes, URL..." aria-label="Search bookmarks" />
          <select id="statusSelect" aria-label="Filter by read status">
            <option value="all">All</option>
            <option value="unread">Unread</option>
            <option value="read">Read</option>
          </select>
          <select id="tagSelect" aria-label="Filter by tag">
            <option value="">All tags</option>
          </select>
        </div>
      </div>

      <div id="feedbackBanner" class="feedback hidden" role="status" aria-live="polite"></div>
      <div id="bookmarkList" class="bookmark-grid"></div>
    </section>
  </main>

  <script src="/js/app.js" defer></script>
</body>
</html>

```

#### `public/css/styles.css`

```css
:root {
  --bg: #0f172a;
  --panel: #1e293b;
  --panel-alt: #162032;
  --text: #f8fafc;
  --muted: #94a3b8;
  --border: #334155;
  --accent: #38bdf8;
  --accent-text: #082f49;
  --success: #22c55e;
  --danger: #ef4444;
  --radius: 10px;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

body {
  margin: 0;
  font-family: system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
  background: var(--bg);
  color: var(--text);
  line-height: 1.5;
}

.container {
  width: min(1140px, 92vw);
  margin: 0 auto;
}

.topbar {
  border-bottom: 1px solid var(--border);
  background: var(--panel-alt);
  padding: 1.25rem 0;
}

.topbar-inner {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
}

h1, h2 {
  margin: 0;
}

.subtitle {
  margin: 0.25rem 0 0;
  color: var(--muted);
  font-size: 0.92rem;
}

.stats {
  display: flex;
  gap: 0.5rem;
  flex-wrap: wrap;
}

.stat-pill {
  background: var(--panel);
  border: 1px solid var(--border);
  padding: 0.35rem 0.7rem;
  border-radius: 999px;
  font-size: 0.85rem;
}

.layout {
  display: grid;
  grid-template-columns: 340px 1fr;
  gap: 1.5rem;
  padding: 1.5rem 0 3rem;
  align-items: start;
}

@media (max-width: 860px) {
  .layout {
    grid-template-columns: 1fr;
  }
}

.panel {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1.25rem;
}

.field {
  margin-top: 0.9rem;
}

label {
  display: block;
  font-size: 0.88rem;
  color: var(--muted);
  margin-bottom: 0.3rem;
}

input,
textarea,
select {
  width: 100%;
  padding: 0.6rem 0.75rem;
  border-radius: 8px;
  border: 1px solid var(--border);
  background: var(--panel-alt);
  color: var(--text);
  font: inherit;
}

input:focus,
textarea:focus,
select:focus {
  outline: 2px solid var(--accent);
  outline-offset: 1px;
}

.checkbox-row {
  display: flex;
  align-items: center;
  gap: 0.5rem;
  margin-top: 0.9rem;
  color: var(--text);
  cursor: pointer;
}

.checkbox-row input {
  width: auto;
}

.form-actions {
  display: flex;
  gap: 0.6rem;
  margin-top: 1.1rem;
}

.btn {
  border: 1px solid transparent;
  border-radius: 8px;
  padding: 0.58rem 0.9rem;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.btn-primary {
  background: var(--accent);
  color: var(--accent-text);
}

.btn-secondary {
  background: transparent;
  border-color: var(--border);
  color: var(--text);
}

.btn-danger {
  background: transparent;
  border-color: rgba(239, 68, 68, 0.5);
  color: #fca5a5;
}

.toolbar {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
  margin-bottom: 1rem;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}

.filters input {
  width: 220px;
}

.filters select {
  width: auto;
  min-width: 120px;
}

.feedback {
  padding: 0.75rem 1rem;
  border-radius: 8px;
  margin-bottom: 1rem;
  font-size: 0.9rem;
  border: 1px solid var(--border);
}

.feedback.error {
  border-color: var(--danger);
  background: rgba(239, 68, 68, 0.14);
  color: #fecaca;
}

.feedback.success {
  border-color: var(--success);
  background: rgba(34, 197, 94, 0.14);
  color: #bbf7d0;
}

.bookmark-grid {
  display: grid;
  gap: 0.85rem;
}

.card {
  background: var(--panel);
  border: 1px solid var(--border);
  border-radius: var(--radius);
  padding: 1rem 1.15rem;
}

.card-top {
  display: flex;
  justify-content: space-between;
  align-items: flex-start;
  gap: 0.75rem;
}

.card-title {
  margin: 0;
  font-size: 1.05rem;
}

.card-title a {
  color: var(--accent);
  text-decoration: none;
}

.card-title a:hover {
  text-decoration: underline;
}

.badge {
  font-size: 0.76rem;
  padding: 0.2rem 0.55rem;
  border-radius: 999px;
  border: 1px solid var(--border);
  white-space: nowrap;
}

.badge.read {
  border-color: rgba(34, 197, 94, 0.5);
  color: #86efac;
}

.badge.unread {
  border-color: rgba(56, 189, 248, 0.5);
  color: #7dd3fc;
}

.card-url {
  margin: 0.25rem 0 0;
  font-size: 0.82rem;
  color: var(--muted);
  word-break: break-all;
}

.card-notes {
  margin: 0.65rem 0 0;
  color: #e2e8f0;
  font-size: 0.92rem;
  white-space: pre-wrap;
}

.tags {
  display: flex;
  flex-wrap: wrap;
  gap: 0.35rem;
  margin-top: 0.75rem;
}

.tag-chip {
  background: var(--panel-alt);
  border: 1px solid var(--border);
  color: var(--muted);
  font-size: 0.78rem;
  padding: 0.15rem 0.5rem;
  border-radius: 6px;
  cursor: pointer;
}

.card-actions {
  display: flex;
  gap: 0.45rem;
  margin-top: 0.9rem;
  flex-wrap: wrap;
}

.empty-state {
  text-align: center;
  color: var(--muted);
  background: var(--panel);
  border: 1px dashed var(--border);
  border-radius: var(--radius);
  padding: 2rem;
}

.hidden {
  display: none;
}

```

#### `public/js/app.js`

```js
const API_BASE = '/api/bookmarks';

const state = {
  bookmarks: [],
  editingId: null,
  q: '',
  status: 'all',
  tag: ''
};

const els = {
  form: document.getElementById('bookmarkForm'),
  formHeading: document.getElementById('formHeading'),
  submitBtn: document.getElementById('submitBtn'),
  cancelEditBtn: document.getElementById('cancelEditBtn'),
  titleInput: document.getElementById('titleInput'),
  urlInput: document.getElementById('urlInput'),
  tagsInput: document.getElementById('tagsInput'),
  notesInput: document.getElementById('notesInput'),
  isReadInput: document.getElementById('isReadInput'),
  searchInput: document.getElementById('searchInput'),
  statusSelect: document.getElementById('statusSelect'),
  tagSelect: document.getElementById('tagSelect'),
  bookmarkList: document.getElementById('bookmarkList'),
  feedbackBanner: document.getElementById('feedbackBanner'),
  statTotal: document.getElementById('statTotal'),
  statUnread: document.getElementById('statUnread'),
  statRead: document.getElementById('statRead')
};

function showFeedback(message, type = 'success') {
  els.feedbackBanner.textContent = message;
  els.feedbackBanner.className = `feedback ${type}`;
}

function clearFeedback() {
  els.feedbackBanner.className = 'feedback hidden';
  els.feedbackBanner.textContent = '';
}

function isSafeHttpUrl(raw) {
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function resetForm() {
  state.editingId = null;
  els.form.reset();
  els.formHeading.textContent = 'Add Bookmark';
  els.submitBtn.textContent = 'Save Bookmark';
  els.cancelEditBtn.classList.add('hidden');
}

function startEdit(bookmark) {
  state.editingId = bookmark._id;
  els.titleInput.value = bookmark.title;
  els.urlInput.value = bookmark.url;
  els.tagsInput.value = (bookmark.tags || []).join(', ');
  els.notesInput.value = bookmark.notes || '';
  els.isReadInput.checked = Boolean(bookmark.isRead);
  els.formHeading.textContent = 'Edit Bookmark';
  els.submitBtn.textContent = 'Update Bookmark';
  els.cancelEditBtn.classList.remove('hidden');
  els.titleInput.focus();
}

function renderStats(meta) {
  els.statTotal.textContent = `Total: ${meta.total ?? 0}`;
  els.statUnread.textContent = `Unread: ${meta.unread ?? 0}`;
  els.statRead.textContent = `Read: ${meta.read ?? 0}`;
}

function renderTagOptions(tags = []) {
  const current = state.tag;
  els.tagSelect.innerHTML = '<option value="">All tags</option>';

  for (const tag of tags) {
    const option = document.createElement('option');
    option.value = tag;
    option.textContent = tag;
    if (tag === current) option.selected = true;
    els.tagSelect.appendChild(option);
  }
}

function renderBookmarks(bookmarks) {
  els.bookmarkList.innerHTML = '';

  if (!bookmarks.length) {
    const empty = document.createElement('div');
    empty.className = 'empty-state';
    empty.textContent = 'No bookmarks match your current filter.';
    els.bookmarkList.appendChild(empty);
    return;
  }

  for (const item of bookmarks) {
    const card = document.createElement('article');
    card.className = 'card';

    const top = document.createElement('div');
    top.className = 'card-top';

    const titleEl = document.createElement('h3');
    titleEl.className = 'card-title';
    if (isSafeHttpUrl(item.url)) {
      const link = document.createElement('a');
      link.href = item.url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.textContent = item.title;
      titleEl.appendChild(link);
    } else {
      titleEl.textContent = item.title;
    }

    const badge = document.createElement('span');
    badge.className = `badge ${item.isRead ? 'read' : 'unread'}`;
    badge.textContent = item.isRead ? 'Read' : 'Unread';

    top.append(titleEl, badge);
    card.appendChild(top);

    const urlEl = document.createElement('p');
    urlEl.className = 'card-url';
    urlEl.textContent = item.url;
    card.appendChild(urlEl);

    if (item.notes) {
      const notesEl = document.createElement('p');
      notesEl.className = 'card-notes';
      notesEl.textContent = item.notes;
      card.appendChild(notesEl);
    }

    if (item.tags && item.tags.length) {
      const tagsWrap = document.createElement('div');
      tagsWrap.className = 'tags';
      for (const t of item.tags) {
        const chip = document.createElement('button');
        chip.type = 'button';
        chip.className = 'tag-chip';
        chip.textContent = `#${t}`;
        chip.addEventListener('click', () => {
          state.tag = state.tag === t ? '' : t;
          els.tagSelect.value = state.tag;
          fetchBookmarks();
        });
        tagsWrap.appendChild(chip);
      }
      card.appendChild(tagsWrap);
    }

    const actions = document.createElement('div');
    actions.className = 'card-actions';

    const toggleBtn = document.createElement('button');
    toggleBtn.type = 'button';
    toggleBtn.className = 'btn btn-secondary';
    toggleBtn.textContent = item.isRead ? 'Mark Unread' : 'Mark Read';
    toggleBtn.addEventListener('click', () => toggleRead(item));

    const editBtn = document.createElement('button');
    editBtn.type = 'button';
    editBtn.className = 'btn btn-secondary';
    editBtn.textContent = 'Edit';
    editBtn.addEventListener('click', () => startEdit(item));

    const deleteBtn = document.createElement('button');
    deleteBtn.type = 'button';
    deleteBtn.className = 'btn btn-danger';
    deleteBtn.textContent = 'Delete';
    deleteBtn.addEventListener('click', () => removeBookmark(item._id));

    actions.append(toggleBtn, editBtn, deleteBtn);
    card.appendChild(actions);

    els.bookmarkList.appendChild(card);
  }
}

async function fetchBookmarks() {
  clearFeedback();
  const params = new URLSearchParams();
  if (state.q) params.set('q', state.q);
  if (state.status !== 'all') params.set('status', state.status);
  if (state.tag) params.set('tag', state.tag);

  const queryStr = params.toString();
  const endpoint = queryStr ? `${API_BASE}?${queryStr}` : API_BASE;

  try {
    const res = await fetch(endpoint);
    const payload = await res.json();
    if (!res.ok) {
      throw new Error(payload?.error?.message || 'Failed to load bookmarks');
    }

    state.bookmarks = payload.data || [];
    renderStats(payload.meta || {});
    renderTagOptions(payload.meta?.tags || []);
    renderBookmarks(state.bookmarks);
  } catch (err) {
    showFeedback(err.message, 'error');
  }
}

async function toggleRead(bookmark) {
  try {
    const res = await fetch(`${API_BASE}/${encodeURIComponent(bookmark._id)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isRead: !bookmark.isRead })
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload?.error?.message || 'Update failed');
    await fetchBookmarks();
  } catch (err) {
    showFeedback(err.message, 'error');
  }
}

async function removeBookmark(id) {
  try {
    const res = await fetch(`${API_BASE}/${encodeURIComponent(id)}`, {
      method: 'DELETE'
    });
    const payload = await res.json();
    if (!res.ok) throw new Error(payload?.error?.message || 'Delete failed');
    if (state.editingId === id) resetForm();
    showFeedback('Bookmark deleted.', 'success');
    await fetchBookmarks();
  } catch (err) {
    showFeedback(err.message, 'error');
  }
}

els.form.addEventListener('submit', async (e) => {
  e.preventDefault();
  clearFeedback();

  const payloadBody = {
    title: els.titleInput.value.trim(),
    url: els.urlInput.value.trim(),
    tags: els.tagsInput.value,
    notes: els.notesInput.value.trim(),
    isRead: els.isReadInput.checked
  };

  if (!payloadBody.title || !isSafeHttpUrl(payloadBody.url)) {
    showFeedback('Please enter a valid title and an http(s) URL.', 'error');
    return;
  }

  const isEditing = Boolean(state.editingId);
  const endpoint = isEditing
    ? `${API_BASE}/${encodeURIComponent(state.editingId)}`
    : API_BASE;
  const method = isEditing ? 'PATCH' : 'POST';

  els.submitBtn.disabled = true;
  try {
    const res = await fetch(endpoint, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payloadBody)
    });
    const payload = await res.json();
    if (!res.ok) {
      const detailText = payload?.error?.details?.map((d) => d.message).join('; ');
      throw new Error(detailText || payload?.error?.message || 'Save failed');
    }

    resetForm();
    showFeedback(isEditing ? 'Bookmark updated.' : 'Bookmark saved.', 'success');
    await fetchBookmarks();
  } catch (err) {
    showFeedback(err.message, 'error');
  } finally {
    els.submitBtn.disabled = false;
  }
});

els.cancelEditBtn.addEventListener('click', () => {
  resetForm();
  clearFeedback();
});

let searchTimer = null;
els.searchInput.addEventListener('input', (e) => {
  clearTimeout(searchTimer);
  const val = e.target.value.trim();
  searchTimer = setTimeout(() => {
    state.q = val;
    fetchBookmarks();
  }, 200);
});

els.statusSelect.addEventListener('change', (e) => {
  state.status = e.target.value;
  fetchBookmarks();
});

els.tagSelect.addEventListener('change', (e) => {
  state.tag = e.target.value;
  fetchBookmarks();
});

fetchBookmarks();

```

---

### 4. Run & Smoke Test

```bash
mkdir bookmark-manager && cd bookmark-manager
# Create the files above, then:
cp .env.example .env
npm install
npm run dev

```

Verify health and CRUD from a second terminal:

```bash
curl -s http://localhost:4000/healthz
curl -s -X POST http://localhost:4000/api/bookmarks \
  -H "Content-Type: application/json" \
  -d '{"title":"Express Routing","url":"https://expressjs.com/en/guide/routing.html","tags":["node","express"],"notes":"Check middleware order"}'
curl -s http://localhost:4000/api/bookmarks

```

If you want to extend this next, we can add a server-side `POST /api/bookmarks/preview` route that fetches `<title>` with SSR protection (blocking private/loopback IPs).
