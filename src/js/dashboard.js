// ================= Constants =================

const MAX_SECTIONS = 4;
const SUBTITLE_MAX = 255;
const PARAGRAPH_MAX = 800;
const SETTINGS_KEY = 'journalSettings';

// Edit / delete light up automatically once the backend exposes them in preload.js
const canUpdatePage = typeof window.api.updatePage === 'function';
const canDeletePage = typeof window.api.deletePage === 'function';

const PAGE_THEMES = {
    'clean-white': { background: '#ffffff', text: '#333333', headings: '#1a1a1a', subtext: '#6b6b6b', rule: 'rgba(0, 0, 0, 0.08)' },
    'calm-blue': { background: '#eef3ff', text: '#2c3e50', headings: '#1a237e', subtext: '#546e7a', rule: 'rgba(26, 35, 126, 0.1)' },
    'sunset': { background: '#fff0f5', text: '#4a4a4a', headings: '#ad1457', subtext: '#795548', rule: 'rgba(173, 20, 87, 0.1)' },
    'parchment': { background: '#fbf3e2', text: '#3e3426', headings: '#2b2118', subtext: '#8a7556', rule: 'rgba(120, 90, 40, 0.14)' },
    'dark-mode': { background: '#1a1f36', text: '#e6e8f0', headings: '#ffffff', subtext: '#b0bec5', rule: 'rgba(255, 255, 255, 0.08)' }
};

const FONT_STACKS = {
    'sans-serif': "'Segoe UI', system-ui, sans-serif",
    'serif': "Georgia, Cambria, 'Times New Roman', serif",
    'monospace': "Consolas, 'Cascadia Mono', monospace"
};

const DEFAULT_SETTINGS = {
    theme: { name: 'clean-white', colors: PAGE_THEMES['clean-white'] },
    pattern: { type: 'none', opacity: 0.1 },
    text: { fontSize: '16', fontFamily: 'sans-serif', lineSpacing: '1.5' },
    editing: { showWordCount: true, spellCheck: true, autoCorrect: false }
};

// ================= DOM =================

const $ = (id) => document.getElementById(id);

const views = {
    view: $('viewPageContent'),
    edit: $('editPageContent'),
    profile: $('profileContent'),
    settings: $('settingsContent')
};

const paper = $('currentPage');
const paperFooter = $('paperFooter');
const pageList = $('pageList');
const pageListPanel = $('pageListPanel');
const pageSearch = $('pageSearch');
const pageIndicator = $('pageIndicator');
const prevPageBtn = $('prevPage');
const nextPageBtn = $('nextPage');
const editCurrentPageBtn = $('editCurrentPage');
const deleteCurrentPageBtn = $('deleteCurrentPage');

const pageTitleInput = $('pageTitle');
const newSectionList = $('newSectionList');
const addNewSectionBtn = $('addNewParagraph');
const savePageBtn = $('savePage');
const draftStatus = $('draftStatus');

const editModal = $('editModal');
const editPageTitle = $('editPageTitle');
const editSectionList = $('editParagraphContainer');
const addEditSectionBtn = $('addParagraph');
const saveEditBtn = $('saveEdit');

const narrowScreen = window.matchMedia('(max-width: 960px)');

// ================= State =================

const userData = UI.getUser();
const draftKey = `draft:${userData?.id}`;

let pages = [];            // sorted by page_number, oldest first
let maxPageNumber = 0;
let currentIndex = -1;
let currentContent = [];
let currentView = 'view';
let searchTerm = '';
let openRequest = 0;       // guards against out-of-order page loads
let removedParagraphIds = [];
let editDirty = false;
let settings = loadSettings();

// ================= Formatting =================

const toDate = (value) => {
    const date = new Date(value);
    return isNaN(date) ? null : date;
};

const formatLongDate = (value) => toDate(value)?.toLocaleDateString(undefined, {
    weekday: 'long', year: 'numeric', month: 'long', day: 'numeric'
}) || '';

const formatShortDate = (value) => toDate(value)?.toLocaleDateString(undefined, {
    month: 'short', day: 'numeric', year: 'numeric'
}) || '';

const dayKey = (date) => `${date.getFullYear()}-${date.getMonth()}-${date.getDate()}`;

const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

const sortSections = (content) => [...content].sort((a, b) =>
    (a.paragraph_pos ?? a.sub_title_pos ?? 0) - (b.paragraph_pos ?? b.sub_title_pos ?? 0));

// ================= Navigation between views =================

function showView(name) {
    if (!views[name]) return;
    currentView = name;
    Object.entries(views).forEach(([key, el]) => el.classList.toggle('hidden', key !== name));
    document.querySelectorAll('.nav-item').forEach(item => {
        const active = item.dataset.view === name;
        item.classList.toggle('active', active);
        if (active) item.setAttribute('aria-current', 'page');
        else item.removeAttribute('aria-current');
    });
    pageListPanel.classList.remove('open');

    if (name === 'edit') {
        if (!newSectionList.children.length) resetEditor();
        pageTitleInput.focus();
    } else if (name === 'profile') {
        renderProfile();
    } else if (name === 'settings') {
        renderSettingsControls();
    }
}

document.querySelectorAll('[data-view]').forEach(el => {
    el.addEventListener('click', () => showView(el.dataset.view));
});

// ================= Header & avatars =================

function renderHeader() {
    const hour = new Date().getHours();
    $('greeting').textContent = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    $('todayLabel').textContent = formatLongDate(new Date());
    document.querySelectorAll('.username').forEach(el => { el.textContent = userData.name; });

    const stats = $('headerStats');
    stats.innerHTML = '';
    const chip = (html) => {
        const el = document.createElement('span');
        el.className = 'chip';
        el.innerHTML = html;
        stats.appendChild(el);
    };
    chip(`<strong>${pages.length}</strong> ${pages.length === 1 ? 'page' : 'pages'}`);
    const streak = currentStreak();
    if (streak > 0) chip(`🔥 <strong>${streak}</strong>-day streak`);
}

function renderAvatars() {
    const image = UI.getAvatar(userData.username);
    [$('sidebarAvatar'), $('profileAvatar')].forEach(el => {
        el.innerHTML = '';
        if (image) {
            const img = document.createElement('img');
            img.src = image;
            img.alt = '';
            el.appendChild(img);
        } else {
            el.textContent = (userData.name || '?').charAt(0);
        }
    });
    $('removeAvatar').classList.toggle('hidden', !image);
}

// ================= Pages: loading =================

async function loadPages() {
    const result = await window.api.pages(userData.id);
    pages = [...(result?.pageContent || [])].sort((a, b) => a.page_number - b.page_number);
    maxPageNumber = Math.max(result?.max_page_number || 0, ...pages.map(p => p.page_number), 0);
    renderHeader();
}

async function openPage(index) {
    if (index < 0 || index >= pages.length) {
        currentIndex = -1;
        currentContent = [];
        renderPage();
        return;
    }
    currentIndex = index;
    const request = ++openRequest;
    paper.classList.add('loading');
    updateReaderControls();
    renderPageList();

    let content = [];
    try {
        content = await window.api.getPageContent(pages[index].page_id) || [];
    } catch (error) {
        console.error('Failed to load page:', error);
        UI.toast('Couldn\'t load this page. Please try again.', 'error');
    }
    if (request !== openRequest) return;
    currentContent = sortSections(content);
    paper.classList.remove('loading');
    renderPage();
}

const openPageByNumber = (pageNumber) =>
    openPage(pages.findIndex(p => p.page_number === pageNumber));

// ================= Pages: rendering =================

function renderPage() {
    paper.classList.remove('loading');
    const page = pages[currentIndex];

    if (!page) {
        paper.innerHTML = `
            <div class="empty-state">
                <div class="emoji">📓</div>
                <h2>Your journal is waiting</h2>
                <p>Capture today's thoughts, big or small. Your first page is one click away.</p>
                <button class="btn" data-action="new-page">Write your first page</button>
            </div>`;
        paper.querySelector('[data-action="new-page"]').addEventListener('click', () => showView('edit'));
        paperFooter.textContent = '';
        updateReaderControls();
        renderPageList();
        return;
    }

    let html = `<div class="page-date">${UI.escapeHtml(formatLongDate(page.create_at))}</div>`;
    html += `<h2>${UI.escapeHtml(page.title)}</h2>`;
    currentContent.forEach(section => {
        if (section.sub_title) html += `<h3 class="diary-subtitle">${UI.escapeHtml(section.sub_title)}</h3>`;
        if (section.paragraph) html += `<p class="diary-paragraph">${UI.escapeHtml(section.paragraph)}</p>`;
    });
    paper.innerHTML = html;

    const words = currentContent.reduce((sum, s) => sum + UI.countWords(s.sub_title) + UI.countWords(s.paragraph), 0);
    const minutes = Math.max(1, Math.round(words / 200));
    paperFooter.textContent = `${plural(words, 'word')} · ${minutes} min read · Page ${page.page_number}`;

    updateReaderControls();
    renderPageList();
}

function updateReaderControls() {
    const hasPage = currentIndex >= 0 && currentIndex < pages.length;
    prevPageBtn.disabled = !hasPage || currentIndex <= 0;
    nextPageBtn.disabled = !hasPage || currentIndex >= pages.length - 1;
    pageIndicator.textContent = hasPage ? `${currentIndex + 1} of ${pages.length}` : 'No pages';

    editCurrentPageBtn.classList.toggle('hidden', !canUpdatePage);
    deleteCurrentPageBtn.classList.toggle('hidden', !canDeletePage);
    editCurrentPageBtn.disabled = !hasPage;
    deleteCurrentPageBtn.disabled = !hasPage;
}

function highlight(text, term) {
    const safe = String(text ?? '');
    const at = term ? safe.toLowerCase().indexOf(term.toLowerCase()) : -1;
    if (at < 0) return UI.escapeHtml(safe);
    return UI.escapeHtml(safe.slice(0, at))
        + `<mark>${UI.escapeHtml(safe.slice(at, at + term.length))}</mark>`
        + UI.escapeHtml(safe.slice(at + term.length));
}

function renderPageList() {
    const term = searchTerm.trim();
    const matches = pages
        .map((page, index) => ({ page, index }))
        .filter(({ page }) => !term || String(page.title ?? '').toLowerCase().includes(term.toLowerCase()))
        .reverse(); // newest first

    pageList.innerHTML = '';
    if (!matches.length) {
        const empty = document.createElement('li');
        empty.className = 'page-list-empty';
        empty.textContent = term ? `No pages match "${term}".` : 'No pages yet.';
        pageList.appendChild(empty);
        return;
    }

    matches.forEach(({ page, index }) => {
        const li = document.createElement('li');
        const btn = document.createElement('button');
        btn.className = 'page-list-item' + (index === currentIndex ? ' active' : '');
        btn.dataset.index = index;
        if (index === currentIndex) btn.setAttribute('aria-current', 'true');
        btn.innerHTML = `
            <span class="title">${highlight(page.title || 'Untitled', term)}</span>
            <span class="meta">Page ${page.page_number} · ${UI.escapeHtml(formatShortDate(page.create_at))}</span>`;
        li.appendChild(btn);
        pageList.appendChild(li);
    });
}

pageList.addEventListener('click', (e) => {
    const item = e.target.closest('.page-list-item');
    if (!item) return;
    openPage(Number(item.dataset.index));
    pageListPanel.classList.remove('open');
});

pageSearch.addEventListener('input', () => {
    searchTerm = pageSearch.value;
    renderPageList();
});

pageSearch.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
        pageList.querySelector('.page-list-item')?.click();
    } else if (e.key === 'Escape') {
        pageSearch.value = '';
        searchTerm = '';
        renderPageList();
        pageSearch.blur();
    }
});

$('togglePageList').addEventListener('click', () => {
    if (narrowScreen.matches) pageListPanel.classList.toggle('open');
    else pageListPanel.classList.toggle('collapsed');
});

prevPageBtn.addEventListener('click', () => { if (currentIndex > 0) openPage(currentIndex - 1); });
nextPageBtn.addEventListener('click', () => { if (currentIndex < pages.length - 1) openPage(currentIndex + 1); });

// ================= Section cards (shared by editor + edit modal) =================

function attachCounter(input, counter, max) {
    const update = () => {
        const length = input.value.length;
        counter.textContent = `${length}/${max}`;
        counter.classList.toggle('near', length >= max * 0.9 && length < max);
        counter.classList.toggle('full', length >= max);
    };
    input.addEventListener('input', update);
    update();
    return update;
}

function createSectionCard({ subtitle = '', paragraph = '', paragraphId = null } = {}, onChange) {
    const card = document.createElement('div');
    card.className = 'section-card';
    if (paragraphId != null) card.dataset.paragraphId = paragraphId;
    card.innerHTML = `
        <div class="section-card-head">
            <span class="section-label"></span>
            <button type="button" class="icon-btn remove-section" title="Remove section" aria-label="Remove section">✕</button>
        </div>
        <div class="counter-wrap">
            <input type="text" class="input subtitle-input" placeholder="Subtitle (optional)"
                maxlength="${SUBTITLE_MAX}" aria-label="Subtitle">
        </div>
        <div class="counter-wrap">
            <textarea class="textarea paragraph-input" placeholder="What's on your mind?"
                maxlength="${PARAGRAPH_MAX}" aria-label="Paragraph"></textarea>
            <span class="char-counter"></span>
        </div>
        <div class="section-meta"><span class="word-count"></span></div>`;

    const subtitleInput = card.querySelector('.subtitle-input');
    const paragraphInput = card.querySelector('.paragraph-input');
    const wordCount = card.querySelector('.word-count');
    subtitleInput.value = subtitle;
    paragraphInput.value = paragraph;
    [subtitleInput, paragraphInput].forEach(input => { input.spellcheck = settings.editing.spellCheck; });

    attachCounter(paragraphInput, card.querySelector('.char-counter'), PARAGRAPH_MAX);
    const updateWords = () => { wordCount.textContent = plural(UI.countWords(paragraphInput.value), 'word'); };
    updateWords();

    paragraphInput.addEventListener('input', updateWords);
    card.addEventListener('input', () => onChange?.());
    return card;
}

function refreshSections(list, addButton) {
    const cards = list.querySelectorAll('.section-card');
    cards.forEach((card, i) => {
        card.querySelector('.section-label').textContent = `Section ${i + 1}`;
        card.querySelector('.remove-section').classList.toggle('hidden', cards.length <= 1);
    });
    addButton.disabled = cards.length >= MAX_SECTIONS;
    addButton.textContent = cards.length >= MAX_SECTIONS
        ? `Maximum of ${MAX_SECTIONS} sections reached`
        : `＋ Add section (${cards.length}/${MAX_SECTIONS})`;
}

const sectionHasText = (card) =>
    !!(card.querySelector('.subtitle-input').value.trim() || card.querySelector('.paragraph-input').value.trim());

// Collects non-empty sections with continuous positions
function collectSections(list) {
    return [...list.querySelectorAll('.section-card')]
        .filter(sectionHasText)
        .map((card, i) => {
            const section = {
                sub_title: card.querySelector('.subtitle-input').value.trim(),
                paragraph: card.querySelector('.paragraph-input').value.trim(),
                sub_title_pos: i + 1,
                paragraph_pos: i + 1
            };
            if (card.dataset.paragraphId) section.paragraph_id = Number(card.dataset.paragraphId);
            return section;
        });
}

// ================= New page editor =================

const updateTitleCounter = attachCounter(pageTitleInput, document.querySelector('[data-counter-for="pageTitle"]'), 255);

function addEditorSection(data) {
    const card = createSectionCard(data, scheduleDraftSave);
    card.querySelector('.remove-section').addEventListener('click', async () => {
        if (sectionHasText(card) && !await UI.confirmDialog({
            title: 'Remove this section?', message: 'Its text will be deleted.', confirmText: 'Remove', danger: true
        })) return;
        card.remove();
        refreshSections(newSectionList, addNewSectionBtn);
        scheduleDraftSave();
    });
    newSectionList.appendChild(card);
    refreshSections(newSectionList, addNewSectionBtn);
    return card;
}

function resetEditor(draft = null) {
    pageTitleInput.value = draft?.title || '';
    pageTitleInput.removeAttribute('aria-invalid');
    updateTitleCounter();
    newSectionList.innerHTML = '';
    const sections = draft?.sections?.length ? draft.sections.slice(0, MAX_SECTIONS) : [{}];
    sections.forEach(addEditorSection);
    draftStatus.textContent = draft ? 'Draft restored' : '';
}

addNewSectionBtn.addEventListener('click', () => {
    if (newSectionList.children.length >= MAX_SECTIONS) return;
    addEditorSection().querySelector('.paragraph-input').focus();
    scheduleDraftSave();
});

const editorHasContent = () =>
    !!pageTitleInput.value.trim() || [...newSectionList.querySelectorAll('.section-card')].some(sectionHasText);

// ---------- Drafts (kept on this device until the page is saved) ----------

let draftTimer = null;

function scheduleDraftSave() {
    clearTimeout(draftTimer);
    draftStatus.textContent = 'Saving draft…';
    draftTimer = setTimeout(saveDraft, 600);
}

function saveDraft() {
    try {
        if (!editorHasContent()) {
            localStorage.removeItem(draftKey);
            draftStatus.textContent = '';
            return;
        }
        const sections = [...newSectionList.querySelectorAll('.section-card')].map(card => ({
            subtitle: card.querySelector('.subtitle-input').value,
            paragraph: card.querySelector('.paragraph-input').value
        }));
        localStorage.setItem(draftKey, JSON.stringify({ title: pageTitleInput.value, sections }));
        draftStatus.textContent = 'Draft saved';
    } catch {
        draftStatus.textContent = '';
    }
}

function loadDraft() {
    try { return JSON.parse(localStorage.getItem(draftKey)); } catch { return null; }
}

function clearDraft() {
    clearTimeout(draftTimer);
    try { localStorage.removeItem(draftKey); } catch { /* storage unavailable */ }
    draftStatus.textContent = '';
}

pageTitleInput.addEventListener('input', () => {
    pageTitleInput.removeAttribute('aria-invalid');
    scheduleDraftSave();
});

$('discardDraft').addEventListener('click', async () => {
    if (editorHasContent() && !await UI.confirmDialog({
        title: 'Discard this page?', message: 'Everything you\'ve written here will be lost.', confirmText: 'Discard', danger: true
    })) return;
    clearDraft();
    resetEditor();
    showView('view');
});

async function saveNewPage() {
    const title = pageTitleInput.value.trim();
    if (!title) {
        pageTitleInput.setAttribute('aria-invalid', 'true');
        pageTitleInput.focus();
        UI.toast('Please give your page a title.', 'warning');
        return;
    }
    const paragraphContents = collectSections(newSectionList);
    if (!paragraphContents.length) {
        newSectionList.querySelector('.paragraph-input')?.focus();
        UI.toast('Write something in at least one section before saving.', 'warning');
        return;
    }

    const now = new Date().toISOString();
    const page = {
        title,
        paragraphContents,
        user_id: userData.id,
        create_at: now,
        update_at: now,
        page_number: maxPageNumber + 1
    };

    UI.setLoading(savePageBtn, true);
    try {
        await window.api.savePage(page);
        clearDraft();
        resetEditor();
        await loadPages();
        showView('view');
        await openPageByNumber(page.page_number);
        UI.toast('Page saved.', 'success');
    } catch (error) {
        console.error('Failed to save page:', error);
        UI.toast('Couldn\'t save your page. Your draft is still here — please try again.', 'error', 5000);
    }
    UI.setLoading(savePageBtn, false);
}

savePageBtn.addEventListener('click', saveNewPage);

// ================= Edit page modal =================

const updateEditTitleCounter = attachCounter(editPageTitle, document.querySelector('[data-counter-for="editPageTitle"]'), 255);
editPageTitle.addEventListener('input', () => {
    editDirty = true;
    editPageTitle.removeAttribute('aria-invalid');
});

function addModalSection(data) {
    const card = createSectionCard(data, () => { editDirty = true; });
    card.querySelector('.remove-section').addEventListener('click', () => {
        if (card.dataset.paragraphId) removedParagraphIds.push(Number(card.dataset.paragraphId));
        card.remove();
        editDirty = true;
        refreshSections(editSectionList, addEditSectionBtn);
    });
    editSectionList.appendChild(card);
    refreshSections(editSectionList, addEditSectionBtn);
    return card;
}

function openEditModal() {
    const page = pages[currentIndex];
    if (!page || !canUpdatePage) return;
    editPageTitle.value = page.title || '';
    editPageTitle.removeAttribute('aria-invalid');
    updateEditTitleCounter();
    editSectionList.innerHTML = '';
    removedParagraphIds = [];
    const sections = currentContent.length ? currentContent : [{}];
    sections.forEach(s => addModalSection({
        subtitle: s.sub_title || '', paragraph: s.paragraph || '', paragraphId: s.paragraph_id ?? null
    }));
    editDirty = false;
    editModal.classList.remove('hidden');
    editPageTitle.focus();
}

async function closeEditModal(force = false) {
    if (!force && editDirty && !await UI.confirmDialog({
        title: 'Discard your changes?', message: 'Your edits to this page haven\'t been saved.', confirmText: 'Discard', danger: true
    })) return;
    editModal.classList.add('hidden');
    editDirty = false;
}

async function saveEditedPage() {
    const page = pages[currentIndex];
    const title = editPageTitle.value.trim();
    if (!page) return;
    if (!title) {
        editPageTitle.setAttribute('aria-invalid', 'true');
        editPageTitle.focus();
        UI.toast('Please give your page a title.', 'warning');
        return;
    }

    // Sections that were emptied out count as removed
    editSectionList.querySelectorAll('.section-card').forEach(card => {
        if (card.dataset.paragraphId && !sectionHasText(card)) removedParagraphIds.push(Number(card.dataset.paragraphId));
    });

    const updatedPage = {
        page_id: page.page_id,
        title,
        user_id: userData.id,
        page_number: page.page_number,
        create_at: page.create_at,
        update_at: new Date().toISOString(),
        paragraphContents: collectSections(editSectionList),
        removedParagraphIds: [...new Set(removedParagraphIds)]
    };

    UI.setLoading(saveEditBtn, true);
    try {
        const result = await window.api.updatePage(updatedPage);
        if (result && result.status === false) throw new Error(result.message);
        await closeEditModal(true);
        await loadPages();
        await openPageByNumber(page.page_number);
        UI.toast('Changes saved.', 'success');
    } catch (error) {
        console.error('Failed to update page:', error);
        UI.toast('Couldn\'t save your changes. Please try again.', 'error', 5000);
    }
    UI.setLoading(saveEditBtn, false);
}

editCurrentPageBtn.addEventListener('click', openEditModal);
saveEditBtn.addEventListener('click', saveEditedPage);
addEditSectionBtn.addEventListener('click', () => {
    if (editSectionList.children.length >= MAX_SECTIONS) return;
    addModalSection().querySelector('.paragraph-input').focus();
    editDirty = true;
});
editModal.querySelectorAll('.close-modal').forEach(btn => btn.addEventListener('click', () => closeEditModal()));
editModal.addEventListener('click', (e) => { if (e.target === editModal) closeEditModal(); });

// ================= Delete page =================

deleteCurrentPageBtn.addEventListener('click', async () => {
    const page = pages[currentIndex];
    if (!page || !canDeletePage) return;
    const confirmed = await UI.confirmDialog({
        title: 'Delete this page?',
        message: `"${page.title}" will be permanently deleted. This can't be undone.`,
        confirmText: 'Delete page',
        danger: true
    });
    if (!confirmed) return;

    try {
        const result = await window.api.deletePage(page.page_id, userData.id);
        if (result && result.status === false) throw new Error(result.message);
        const nextIndex = Math.min(currentIndex, pages.length - 2);
        await loadPages();
        await openPage(nextIndex);
        UI.toast('Page deleted.', 'success');
    } catch (error) {
        console.error('Failed to delete page:', error);
        UI.toast('Couldn\'t delete this page. Please try again.', 'error');
    }
});

// ================= Profile =================

function currentStreak() {
    const days = new Set(pages.map(p => toDate(p.create_at)).filter(Boolean).map(dayKey));
    const cursor = new Date();
    if (!days.has(dayKey(cursor))) cursor.setDate(cursor.getDate() - 1); // today not written yet is fine
    let streak = 0;
    while (days.has(dayKey(cursor))) {
        streak++;
        cursor.setDate(cursor.getDate() - 1);
    }
    return streak;
}

function renderProfile() {
    const dates = pages.map(p => toDate(p.create_at)).filter(Boolean).sort((a, b) => a - b);
    const daysJournaled = new Set(dates.map(dayKey)).size;
    const stats = [
        { value: pages.length, label: 'Pages written' },
        { value: daysJournaled, label: 'Days journaled' },
        { value: `${currentStreak()} 🔥`, label: 'Current streak (days)' },
        { value: dates.length ? formatShortDate(dates[0]) : '—', label: 'First entry' },
        { value: dates.length ? formatShortDate(dates[dates.length - 1]) : '—', label: 'Latest entry' }
    ];
    $('profileStats').innerHTML = stats.map(s => `
        <div class="stat">
            <div class="value">${UI.escapeHtml(s.value)}</div>
            <div class="label">${UI.escapeHtml(s.label)}</div>
        </div>`).join('');
    renderAvatars();
}

const avatarInput = $('avatarInput');
[$('profileAvatar'), $('changeAvatar')].forEach(el => el.addEventListener('click', () => avatarInput.click()));

avatarInput.addEventListener('change', async () => {
    const file = avatarInput.files[0];
    avatarInput.value = '';
    if (!file) return;
    try {
        UI.setAvatar(userData.username, await UI.resizeImage(file));
        renderAvatars();
        UI.toast('Profile picture updated.', 'success');
    } catch (error) {
        UI.toast(error.message, 'error');
    }
});

$('removeAvatar').addEventListener('click', () => {
    UI.setAvatar(userData.username, null);
    renderAvatars();
});

// ================= Settings =================

function loadSettings() {
    let saved = null;
    try { saved = JSON.parse(localStorage.getItem(SETTINGS_KEY)); } catch { /* ignore */ }
    const merged = {
        theme: { ...DEFAULT_SETTINGS.theme, ...saved?.theme },
        pattern: { ...DEFAULT_SETTINGS.pattern, ...saved?.pattern },
        text: { ...DEFAULT_SETTINGS.text, ...saved?.text },
        editing: { ...DEFAULT_SETTINGS.editing, ...saved?.editing }
    };
    if (!PAGE_THEMES[merged.theme.name]) merged.theme.name = DEFAULT_SETTINGS.theme.name;
    merged.theme.colors = PAGE_THEMES[merged.theme.name];
    return merged;
}

function persistSettings() {
    settings.theme.colors = PAGE_THEMES[settings.theme.name];
    try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* storage unavailable */ }
    applySettings();
}

function applyPaperSettings(el) {
    const colors = PAGE_THEMES[settings.theme.name];
    el.style.setProperty('--page-bg', colors.background);
    el.style.setProperty('--page-text', colors.text);
    el.style.setProperty('--page-heading', colors.headings);
    el.style.setProperty('--page-subtext', colors.subtext);
    el.style.setProperty('--page-rule', colors.rule);
    el.style.setProperty('--page-font', FONT_STACKS[settings.text.fontFamily] || FONT_STACKS['sans-serif']);
    el.style.setProperty('--page-font-size', `${settings.text.fontSize}px`);
    el.style.setProperty('--page-line', settings.text.lineSpacing);
    el.classList.remove('pattern-none', 'pattern-lines', 'pattern-dots');
    el.classList.add(`pattern-${settings.pattern.type}`);
}

function applySettings() {
    applyPaperSettings(paper);
    applyPaperSettings($('settingsPreview'));
    document.body.classList.toggle('hide-word-count', !settings.editing.showWordCount);
    document.querySelectorAll('.input, .textarea').forEach(input => {
        input.spellcheck = settings.editing.spellCheck;
    });
}

function renderSettingsControls() {
    document.querySelectorAll('[data-theme-name]').forEach(btn =>
        btn.setAttribute('aria-checked', btn.dataset.themeName === settings.theme.name));
    document.querySelectorAll('[data-pattern]').forEach(btn =>
        btn.setAttribute('aria-checked', btn.dataset.pattern === settings.pattern.type));
    document.querySelectorAll('[data-app-theme]').forEach(btn =>
        btn.setAttribute('aria-checked', btn.dataset.appTheme === UI.getTheme()));
    $('fontSize').value = settings.text.fontSize;
    $('fontSizeValue').textContent = `${settings.text.fontSize}px`;
    $('fontFamily').value = settings.text.fontFamily;
    $('lineSpacing').value = settings.text.lineSpacing;
    $('showWordCount').checked = settings.editing.showWordCount;
    $('spellCheck').checked = settings.editing.spellCheck;
}

document.querySelectorAll('[data-theme-name]').forEach(btn => btn.addEventListener('click', () => {
    settings.theme.name = btn.dataset.themeName;
    persistSettings();
    renderSettingsControls();
}));

document.querySelectorAll('[data-pattern]').forEach(btn => btn.addEventListener('click', () => {
    settings.pattern.type = btn.dataset.pattern;
    persistSettings();
    renderSettingsControls();
}));

document.querySelectorAll('[data-app-theme]').forEach(btn => btn.addEventListener('click', () => {
    UI.setTheme(btn.dataset.appTheme);
}));
UI.onThemeChange(renderSettingsControls);

$('fontSize').addEventListener('input', (e) => {
    settings.text.fontSize = e.target.value;
    $('fontSizeValue').textContent = `${e.target.value}px`;
    persistSettings();
});

$('fontFamily').addEventListener('change', (e) => { settings.text.fontFamily = e.target.value; persistSettings(); });
$('lineSpacing').addEventListener('change', (e) => { settings.text.lineSpacing = e.target.value; persistSettings(); });
$('showWordCount').addEventListener('change', (e) => { settings.editing.showWordCount = e.target.checked; persistSettings(); });
$('spellCheck').addEventListener('change', (e) => { settings.editing.spellCheck = e.target.checked; persistSettings(); });

$('resetSettings').addEventListener('click', async () => {
    if (!await UI.confirmDialog({
        title: 'Reset settings?', message: 'Page theme, pattern and text preferences will go back to their defaults.', confirmText: 'Reset'
    })) return;
    settings = structuredClone(DEFAULT_SETTINGS);
    persistSettings();
    renderSettingsControls();
    UI.toast('Settings reset to defaults.', 'success');
});

// ================= Log out =================

document.querySelectorAll('.log-out').forEach(btn => btn.addEventListener('click', () => {
    UI.clearUser();
    window.api.navigate('index.html');
}));

// ================= Keyboard shortcuts =================

const isTyping = (el) => el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

document.addEventListener('keydown', (e) => {
    const modalOpen = !editModal.classList.contains('hidden');
    const ctrl = e.ctrlKey || e.metaKey;

    if (ctrl && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (modalOpen) saveEditedPage();
        else if (currentView === 'edit') saveNewPage();
        return;
    }
    if (ctrl && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        if (!modalOpen) showView('edit');
        return;
    }
    if (e.key === 'Escape' && modalOpen && !document.querySelector('.modal:not(#editModal)')) {
        closeEditModal();
        return;
    }
    if (modalOpen || isTyping(document.activeElement) || ctrl || e.altKey) return;

    if (currentView === 'view' && e.key === 'ArrowLeft') prevPageBtn.click();
    if (currentView === 'view' && e.key === 'ArrowRight') nextPageBtn.click();
    if (e.key === '/') {
        e.preventDefault();
        showView('view');
        if (narrowScreen.matches) pageListPanel.classList.add('open');
        else pageListPanel.classList.remove('collapsed');
        pageSearch.focus();
    }
});

// ================= Init =================

async function init() {
    if (!userData || userData.id == null) {
        UI.clearUser();
        window.api.navigate('src/html/login.html');
        return;
    }

    UI.bindThemeToggles();
    applySettings();
    renderHeader();
    renderAvatars();
    paper.classList.add('loading');

    const draft = loadDraft();
    resetEditor(draft);

    try {
        await loadPages();
        await openPage(pages.length - 1); // open the most recent page
    } catch (error) {
        console.error('Failed to load pages:', error);
        renderPage();
        UI.toast('Couldn\'t load your pages. Please restart the app.', 'error', 6000);
    }
}

init();
