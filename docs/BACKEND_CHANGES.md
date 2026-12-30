# Backend tickets for the UI redesign

**Epic:** SD-E1 — Backend support for the redesigned UI
**Component:** Backend (Electron main process, `preload.js`, `database/`)
**Context:** The UI redesign under `src/` is finished, and no backend files were changed. This epic lists the backend work, as small tickets, needed for every UI feature to work fully.

> Ticket keys (`SD-1`, `SD-2`, …) are placeholders. Replace them with real Jira keys when you import.
> Story points use the Fibonacci scale (1 = under an hour, 2 = half a day, 3 = about a day).

The UI **checks which features exist**. The **Edit** and **Delete** buttons stay hidden until `window.api.updatePage` / `window.api.deletePage` exist in `preload.js`. When those tickets are done, the buttons show up automatically, with no UI change.

---

## Overview

| Key | Type | Summary | Priority | Points | Depends on |
|-----|------|---------|----------|--------|------------|
| **Edit page** |||||
| SD-1 | Task | Add `update-page` handler: update page title and `update_at` | High | 1 | — |
| SD-2 | Task | Extend `update-page` to update, insert and delete paragraphs | High | 2 | SD-1 |
| SD-3 | Task | Expose `updatePage` in `preload.js` | High | 1 | SD-2 |
| SD-4 | Bug | Remove or fix broken `updateAllPageContent` | Medium | 1 | SD-2 |
| **Delete page** |||||
| SD-5 | Task | Add `delete-page` handler | High | 1 | — |
| SD-6 | Task | Expose `deletePage` in `preload.js` | High | 1 | SD-5 |
| SD-7 | Bug | Replace string-built SQL in `removeParagraphsByPageId` | Medium | 1 | — |
| **Sign-up** |||||
| SD-8 | Task | Return `userId` from `addUser` | Medium | 1 | — |
| SD-9 | Bug | `addUser` resolves `undefined` on database error | Medium | 1 | — |
| SD-10 | Task (Frontend) | Use `result.userId` in sign-up and drop the extra login call | Low | 1 | SD-8 |
| **Security** |||||
| SD-11 | Story | Hash passwords on sign-up and verify hashes on login | Highest | 3 | — |
| SD-12 | Task | Upgrade existing plain-text passwords on next login | Highest | 2 | SD-11 |
| SD-13 | Bug | `get-page-content` doesn't check page ownership | High | 1 | — |
| SD-14 | Task | Validate username and password rules on the backend | Medium | 1 | — |
| **Cleanup** |||||
| SD-15 | Task | Rename misleading `pages(pageId, userId)` argument | Low | 1 | — |
| **Optional features** |||||
| SD-16 | Task | Add `profile_image` column to `users` | Low | 1 | — |
| SD-17 | Task | Add `getProfile` / `setProfileImage` APIs | Low | 2 | SD-16 |
| SD-18 | Task (Frontend) | Load and save avatar through the API instead of `localStorage` | Low | 1 | SD-17 |
| SD-19 | Task | Add `user_settings` table and `getSettings` / `saveSettings` APIs | Low | 2 | — |
| SD-20 | Task (Frontend) | Load and save settings through the API instead of `localStorage` | Low | 2 | SD-19 |
| SD-21 | Task | Add `searchPages` API that searches titles and paragraphs | Low | 2 | — |
| SD-22 | Task (Frontend) | Use `searchPages` in the Journal search box | Low | 2 | SD-21 |
| SD-23 | Spike | Investigate social login (Google / GitHub) | Low | 3 | — |

**Suggested order:** Sprint 1 → SD-11, SD-12, SD-13, SD-1, SD-2, SD-3, SD-5, SD-6. Sprint 2 → SD-4, SD-7, SD-8, SD-9, SD-10, SD-14, SD-15. Backlog → SD-16 to SD-23.

---

## Edit page

### SD-1 — Add `update-page` handler: update page title and `update_at`

**Type:** Task · **Priority:** High · **Points:** 1 · **Labels:** `backend`, `edit-page`

**Description**
As a user, I want to change the title of a saved page, so that I can fix mistakes.

Add an `ipcMain.handle('update-page', …)` handler in `main.js`. In this ticket it only updates the `page` row. Paragraphs are handled in SD-2.

**Acceptance criteria**
- [ ] `update-page` runs `UPDATE page SET title = ?, update_at = ? WHERE page_id = ? AND user_id = ?`.
- [ ] A page that belongs to another user isn't changed.
- [ ] Returns `{ status: true, message }` on success, and `{ status: false, message }` or throws on failure.

**Technical notes**
- The column is `update_at`, not `updated_at` (see `database/models.js`).
- Payload shape is in SD-2.

---

### SD-2 — Extend `update-page` to update, insert and delete paragraphs

**Type:** Task · **Priority:** High · **Points:** 2 · **Labels:** `backend`, `edit-page` · **Depends on:** SD-1

**Description**
In the Edit window, users can change sections, add new ones and remove existing ones. The handler must apply all of these changes in a single transaction.

**Payload sent by the UI**
```js
{
  page_id: 12,
  title: "Edited title",
  user_id: 1,
  page_number: 3,
  create_at: "2026-12-30T11:07:43.253Z",   // unchanged
  update_at: "2026-12-30T11:10:02.000Z",   // new timestamp
  paragraphContents: [
    { paragraph_id: 31, sub_title: "Morning", paragraph: "…", sub_title_pos: 1, paragraph_pos: 1 }, // UPDATE
    { sub_title: "Evening", paragraph: "…", sub_title_pos: 2, paragraph_pos: 2 }                    // INSERT
  ],
  removedParagraphIds: [32]                // DELETE
}
```

**Acceptance criteria**
- [ ] Paragraphs that have a `paragraph_id` are updated.
- [ ] Paragraphs without a `paragraph_id` are inserted with the page's `page_id`.
- [ ] Every id in `removedParagraphIds` is deleted, but only when it belongs to `page_id`.
- [ ] All changes, including SD-1's title update, run in a single `db.transaction`. If one step fails, nothing is saved.
- [ ] A page never ends up with more than 4 paragraphs.

**Technical notes — reference implementation (tested with the new UI)**
```js
ipcMain.handle('update-page', (_, page) => {
    db.transaction(() => {
        db.prepare('UPDATE page SET title = ?, update_at = ? WHERE page_id = ? AND user_id = ?')
            .run(page.title, page.update_at, page.page_id, page.user_id);

        const del = db.prepare('DELETE FROM paragraphs WHERE paragraph_id = ? AND page_id = ?');
        for (const id of page.removedParagraphIds || []) del.run(id, page.page_id);

        const upd = db.prepare(`UPDATE paragraphs SET sub_title = ?, paragraph = ?, paragraph_pos = ?, sub_title_pos = ?
                                WHERE paragraph_id = ? AND page_id = ?`);
        const ins = db.prepare(`INSERT INTO paragraphs (sub_title, paragraph, paragraph_pos, sub_title_pos, page_id)
                                VALUES (?, ?, ?, ?, ?)`);
        for (const p of page.paragraphContents) {
            if (p.paragraph_id) upd.run(p.sub_title, p.paragraph, p.paragraph_pos, p.sub_title_pos, p.paragraph_id, page.page_id);
            else ins.run(p.sub_title, p.paragraph, p.paragraph_pos, p.sub_title_pos, page.page_id);
        }
    })();
    return { status: true, message: 'Page updated.' };
});
```
- The page-ownership check in SD-1 should also cover paragraphs: if the `UPDATE page` changes 0 rows, stop and return `{ status: false }`.

---

### SD-3 — Expose `updatePage` in `preload.js`

**Type:** Task · **Priority:** High · **Points:** 1 · **Labels:** `backend`, `edit-page` · **Depends on:** SD-2

**Description**
Make the handler callable from the UI.

**Acceptance criteria**
- [ ] `preload.js` exposes `updatePage: (page) => ipcRenderer.invoke('update-page', page)`.
- [ ] The **Edit** button appears in the Journal view without any UI change.
- [ ] Manual test: edit a title, change a section, remove a section and add a section. After saving, the page shows all four changes, and they're still there after restarting the app.

---

### SD-4 — Remove or fix broken `updateAllPageContent`

**Type:** Bug · **Priority:** Medium · **Points:** 1 · **Labels:** `backend`, `tech-debt` · **Depends on:** SD-2

**Description**
`database/pageContent.js → updateAllPageContent` fails on every call. Nothing uses it today, but it will mislead anyone who tries to use it later.

**Bugs found**
1. It uses the column `updated_at`; the schema has `update_at`.
2. The paragraph query has a misspelled column (`sub_tile_pos`) and no `?` placeholder after it, so the SQL is invalid.
3. `pageQuery` has 3 placeholders but `.run()` gets 4 values.
4. It uses `lastInsertRowid` after an `UPDATE`, which gives the wrong `page_id`.
5. It has no `user_id` check, and it can't insert or delete paragraphs.

**Acceptance criteria**
- [ ] Either delete the function and its export, or move SD-2's logic into it and call it from `main.js`.
- [ ] No other code still refers to the broken version.

---

## Delete page

### SD-5 — Add `delete-page` handler

**Type:** Task · **Priority:** High · **Points:** 1 · **Labels:** `backend`, `delete-page`

**Description**
As a user, I want to delete a page I no longer want.

**Acceptance criteria**
- [ ] `ipcMain.handle('delete-page', (_, pageId, userId) => …)` deletes the page's paragraphs and then the page, in one transaction.
- [ ] Only deletes the page when `user_id` matches.
- [ ] Returns `{ status: true }` on success, and `{ status: false, message }` or throws on failure.

**Technical notes**
```js
ipcMain.handle('delete-page', (_, pageId, userId) => {
    db.transaction(() => {
        db.prepare('DELETE FROM paragraphs WHERE page_id = ?').run(pageId);
        db.prepare('DELETE FROM page WHERE page_id = ? AND user_id = ?').run(pageId, userId);
    })();
    return { status: true, message: 'Page deleted.' };
});
```
- The UI shows its own confirmation dialog before calling this.
- `removePageByPageId` in `database/removeDBRows.js` can be reused, with a `user_id` condition added.
- Check ownership *before* deleting the paragraphs. Otherwise another user's paragraphs could be deleted even though their page survives.

---

### SD-6 — Expose `deletePage` in `preload.js`

**Type:** Task · **Priority:** High · **Points:** 1 · **Labels:** `backend`, `delete-page` · **Depends on:** SD-5

**Acceptance criteria**
- [ ] `preload.js` exposes `deletePage: (pageId, userId) => ipcRenderer.invoke('delete-page', pageId, userId)`.
- [ ] The **Delete** button appears in the Journal view without any UI change.
- [ ] Manual test: deleting the only page shows the "Your journal is waiting" empty state, and deleting one of several pages opens a neighboring page.

---

### SD-7 — Replace string-built SQL in `removeParagraphsByPageId`

**Type:** Bug · **Priority:** Medium · **Points:** 1 · **Labels:** `backend`, `security`

**Description**
`database/removeDBRows.js → removeParagraphsByPageId` builds its query by inserting values into the string: `WHERE page_id in (${page_ids})`. That allows SQL injection if a caller ever passes user input.

**Acceptance criteria**
- [ ] The query uses `?` placeholders, one per id (for example `ids.map(() => '?').join(',')`).
- [ ] Remove the `console.log` that prints the query.
- [ ] Existing callers still work.

---

## Sign-up

### SD-8 — Return `userId` from `addUser`

**Type:** Task · **Priority:** Medium · **Points:** 1 · **Labels:** `backend`, `auth`

**Description**
`addUser` resolves `{ status: true, message }` without the new user's id. The UI currently works around this by calling `login` right after sign-up.

**Acceptance criteria**
- [ ] On success, `addUser` resolves `{ status: true, message, userId: result.lastInsertRowid }`.
- [ ] The existing `{ status: false, message: 'User alread exists.' }` response stays the same. The UI matches on the word "exist".

---

### SD-9 — `addUser` resolves `undefined` on database error

**Type:** Bug · **Priority:** Medium · **Points:** 1 · **Labels:** `backend`, `auth`

**Description**
The exported `addUser` wrapper ends with `.catch(err => console.log(err))`. A database error therefore resolves to `undefined`, and the user only sees a generic message.

**Acceptance criteria**
- [ ] On error, it resolves `{ status: false, message: err.message }` (or a friendlier message).
- [ ] The error is still logged on the backend.

---

### SD-10 — Use `result.userId` in sign-up and drop the extra login call

**Type:** Task (Frontend) · **Priority:** Low · **Points:** 1 · **Labels:** `frontend`, `auth` · **Depends on:** SD-8

**Acceptance criteria**
- [ ] `src/js/signup.js` uses `result.userId` when it's present.
- [ ] If `userId` is missing, it still falls back to `login`, for compatibility.

---

## Security

### SD-11 — Hash passwords on sign-up and verify hashes on login

**Type:** Story · **Priority:** Highest · **Points:** 3 · **Labels:** `backend`, `security`, `auth`

**Description**
Passwords are stored in plain text in `users.password`. Anyone who has the `simpledairy.db` file can read every password.

**Acceptance criteria**
- [ ] On sign-up, the password is hashed with a salted, slow hash (Node's built-in `crypto.scrypt`, or `bcrypt`/`argon2`).
- [ ] The stored value includes the salt, for example `scrypt$<salt>$<hash>`.
- [ ] `validateUser` looks up the user by username only, then compares hashes with `crypto.timingSafeEqual`.
- [ ] The SQL no longer compares `password = ?`.
- [ ] Login still returns the same response shape: `{ success, user: { id, username } }`.

**Technical notes**
- SQLite ignores the length in `varchar(40)`, so the column doesn't need to change.

---

### SD-12 — Upgrade existing plain-text passwords on next login

**Type:** Task · **Priority:** Highest · **Points:** 2 · **Labels:** `backend`, `security`, `auth` · **Depends on:** SD-11

**Description**
Users created before SD-11 have plain-text passwords. They must still be able to log in, and their passwords should be upgraded without anything they need to do.

**Acceptance criteria**
- [ ] If the stored value isn't in the hash format, compare it as plain text **once**.
- [ ] If that check succeeds, replace the stored value with a hash right away.
- [ ] After one successful login, the account has no plain-text password left.

---

### SD-13 — `get-page-content` doesn't check page ownership

**Type:** Bug · **Priority:** High · **Points:** 1 · **Labels:** `backend`, `security`

**Description**
`get-page-content` returns the paragraphs of any `pageId`, whoever owns the page.

**Acceptance criteria**
- [ ] The handler also takes `userId` and joins on `page.user_id`.
- [ ] It returns `[]` for pages that belong to another user.
- [ ] Update `preload.js` to `getPageContent: (pageId, userId) => …`.
- [ ] Frontend follow-up: pass `userData.id` in `src/js/dashboard.js`. This is a one-line change.

---

### SD-14 — Validate username and password rules on the backend

**Type:** Task · **Priority:** Medium · **Points:** 1 · **Labels:** `backend`, `auth`

**Description**
Only the UI enforces the sign-up rules today.

**Acceptance criteria**
- [ ] `addUser` rejects usernames under 3 characters or containing spaces.
- [ ] `addUser` rejects passwords under 6 characters.
- [ ] It returns `{ status: false, message }` with a readable message, which the UI displays as is.
- [ ] Usernames are trimmed before saving.

---

## Cleanup

### SD-15 — Rename misleading `pages(pageId, userId)` argument

**Type:** Task · **Priority:** Low · **Points:** 1 · **Labels:** `backend`, `tech-debt`

**Description**
`preload.js` declares `pages: (pageId, userId)`, but the first argument is actually the **user id**. `main.js` and `collectUserPages` use it that way.

**Acceptance criteria**
- [ ] The signature is `pages: (userId) => ipcRenderer.invoke('pages', userId)`.
- [ ] The `main.js` handler uses `userId`.
- [ ] Behavior doesn't change: the UI already passes the user id.

---

## Optional features

### SD-16 — Add `profile_image` column to `users`

**Type:** Task · **Priority:** Low · **Points:** 1 · **Labels:** `backend`, `profile`, `migration`

**Acceptance criteria**
- [ ] The migration in `database/models.js` adds `profile_image TEXT`.
- [ ] It's safe to run on an existing database: check `PRAGMA table_info(users)` before running `ALTER TABLE`.

---

### SD-17 — Add `getProfile` / `setProfileImage` APIs

**Type:** Task · **Priority:** Low · **Points:** 2 · **Labels:** `backend`, `profile` · **Depends on:** SD-16

**Description**
Profile pictures are currently kept in `localStorage` (`avatar:<username>`), so they only exist on one device.

**Acceptance criteria**
- [ ] `getProfile(userId)` → `{ username, profile_image }`.
- [ ] `setProfileImage(userId, dataUrl)` saves the image, or clears it when `dataUrl` is `null`.
- [ ] Rejects values that don't start with `data:image/`, and values over 200 KB. The UI sends a 160×160 JPEG of about 10–20 KB.
- [ ] Both are exposed in `preload.js`.

---

### SD-18 — Load and save avatar through the API instead of `localStorage`

**Type:** Task (Frontend) · **Priority:** Low · **Points:** 1 · **Labels:** `frontend`, `profile` · **Depends on:** SD-17

**Acceptance criteria**
- [ ] `UI.getAvatar` / `UI.setAvatar` in `src/js/ui.js` call the new APIs.
- [ ] Avatars already in `localStorage` are uploaded the first time and then removed from `localStorage`.

---

### SD-19 — Add `user_settings` table and `getSettings` / `saveSettings` APIs

**Type:** Task · **Priority:** Low · **Points:** 2 · **Labels:** `backend`, `settings`

**Description**
Settings live in `localStorage['journalSettings']` and `localStorage['appTheme']`, so every account on the same computer shares them.

**Acceptance criteria**
- [ ] New table `user_settings(user_id INTEGER PRIMARY KEY, settings TEXT)`, where `settings` holds JSON.
- [ ] `getSettings(userId)` returns the parsed object, or `null`.
- [ ] `saveSettings(userId, settings)` upserts the row.
- [ ] Both are exposed in `preload.js`.

---

### SD-20 — Load and save settings through the API instead of `localStorage`

**Type:** Task (Frontend) · **Priority:** Low · **Points:** 2 · **Labels:** `frontend`, `settings` · **Depends on:** SD-19

**Acceptance criteria**
- [ ] `loadSettings` / `persistSettings` in `src/js/dashboard.js` use the API.
- [ ] Existing `localStorage` settings are uploaded the first time.
- [ ] Settings still save automatically when changed.

---

### SD-21 — Add `searchPages` API that searches titles and paragraphs

**Type:** Task · **Priority:** Low · **Points:** 2 · **Labels:** `backend`, `search`

**Description**
The Journal search box filters by title only, because the UI only has page content after a page is opened.

**Acceptance criteria**
- [ ] `searchPages(userId, term)` → `[{ page_id, title, create_at, page_number }]`, with no duplicates.
- [ ] It matches `title`, `sub_title` and `paragraph`, case-insensitively.
- [ ] The query uses placeholders, with `%` added to the value rather than written into the SQL string.

**Technical notes**
```sql
SELECT DISTINCT p.page_id, p.title, p.create_at, p.page_number
FROM page p LEFT JOIN paragraphs g ON g.page_id = p.page_id
WHERE p.user_id = ? AND (p.title LIKE ? OR g.sub_title LIKE ? OR g.paragraph LIKE ?)
ORDER BY p.page_number;
```

---

### SD-22 — Use `searchPages` in the Journal search box

**Type:** Task (Frontend) · **Priority:** Low · **Points:** 2 · **Labels:** `frontend`, `search` · **Depends on:** SD-21

**Acceptance criteria**
- [ ] Search calls `searchPages`, with a debounce of about 250 ms.
- [ ] If `searchPages` isn't available, it falls back to filtering titles.
- [ ] Matches in the title are still highlighted.

---

### SD-23 — Investigate social login (Google / GitHub)

**Type:** Spike · **Priority:** Low · **Points:** 3 · **Labels:** `backend`, `auth`, `spike`

**Description**
The social login buttons on the login page are disabled and say "Coming soon". The current `social-login` channel uses `ipcRenderer.send`, so it can't return a result, and it only logs to the console.

**Expected outcome**
- [ ] A short write-up of how to do OAuth in Electron: system browser plus a loopback redirect or custom protocol, and PKCE.
- [ ] A proposed change to the `users` table (for example `provider`, `provider_user_id`).
- [ ] A recommendation on which providers to support first.
- [ ] Follow-up tickets created. The channel should move to `ipcRenderer.invoke` and resolve the same shape as `login`: `{ success, user: { id, username } }`.
