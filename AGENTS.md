# demiculus.com — project rules

Personal essay site for Demi Yilmaz (cofounder of Colonist.io). Jekyll-based, hosted at demiculus.com. Essays are short, lean, contrarian — treat every sentence as a tax on the reader's attention.

## Stack & local dev

- **Jekyll** site. Run locally with `preview_start` on the `jekyll` config (not `bundle exec` in Bash).
- **Dev URL is `http://localhost:4000`** — plain HTTP. `https://` will fail. Jekyll does not serve HTTPS locally.
- **`_config.yml` changes require a server restart.** Jekyll does NOT hot-reload config. Use `preview_stop` + `preview_start` after editing it. Content/CSS changes do hot-reload.
- **CSS is cache-busted** via `?v={{ site.time | date: '%s' }}` in `_includes/head.html`. Don't undo this.
- Essays live as `.md` files at repo root (not `_posts/`). Pretty permalinks: a file at `foo.md` serves at `/foo/`.
- `_data/essays.yml` is the source of truth for essay ordering on the home page (Recent Essays list). Slug must match the `.md` filename.

## Essay lifecycle

### Adding an essay
1. Create `<slug>.md` at repo root with front matter:
   ```yaml
   ---
   layout: default
   title: <Title>
   description: <One short sentence.>
   created: YYYY-MM-DD
   updated: YYYY-MM-DD
   ---
   ```
2. Add entry to `_data/essays.yml` (slug + title, for home-page ordering).
3. Home page auto-limits to the first 6 entries in `_data/essays.yml` — reorder that file to feature different essays.
4. **Verify sync** (see below).

### Removing an essay
Two touch points, both required:
1. `rm <slug>.md`
2. Remove the `- slug: <slug>` block from `_data/essays.yml`
3. **Verify sync** (see below).

Verify removal with `curl -I http://localhost:4000/<slug>/` → 404.

### Sync invariant: essay `.md` files ⇄ `_data/essays.yml`

Every essay `.md` at the repo root must have a matching `slug` entry in `_data/essays.yml`, and vice versa. Drift causes silent breakage:
- Essay in YAML but no `.md` → home page links to a 404.
- Essay `.md` but not in YAML → essay missing from home list and `feed.xml`.

Collection pages (`kind: collection`, listed in `_data/collections.yml`) are not essays. Exclude them from this check.

**Always run this check after adding or removing an essay:**
```sh
diff <(ls *.md | grep -vE '^(CLAUDE|AGENTS|index|about|essays|collections|resume|404|anime|eats|timeline)\.md$' | sed 's/\.md$//' | grep -vxF -f <(grep '^- slug:' _data/collections.yml | sed -E 's/.*slug: *"?([^"]*)"?.*/\1/') | sort) \
     <(grep '^- slug:' _data/essays.yml | sed -E 's/.*slug: *"?([^"]*)"?.*/\1/' | sort)
```
Empty output = in sync. Any output = fix the drift before continuing.

### Dates
Pull `created` / `updated` from git:
```sh
git log --follow --format='%ai' -- <slug>.md | tail -1  # created
git log --follow --format='%ai' -- <slug>.md | head -1  # updated
```
Dates render via `_layouts/default.html` when front matter has `created:` and/or `updated:`.

## Essays-page plumbing

- `/essays/` (essays.md) iterates `site.pages` and keeps pages with a description that are not `kind: collection`. `essays.md` sets `redirect_from: /writing/` so old links still resolve.
- Home (index.md) iterates `_data/essays.yml` with `limit: 6`.
- Read More (`_includes/related.html`) shows 3 random related essays under each essay.
- All three views share the same description field — change it in one place and verify all three.

## Copy style

- **Descriptions are one short sentence.** Ideally under 12 words. Sentence case, not Title Case.
- **Offer 3–5 alternatives when proposing copy.** The user iterates on wording and picks one. Don't commit a single option unless asked.
- **Match the site's voice:** direct, contrarian, no hedging, no "I think", no "maybe." Examples:
  - Good: "Five sentences beat a hundred."
  - Good: "Remote isn't freedom. It's a different discipline."
  - Good: "Written rules are the decoy. The real ones stay hidden."
- **Avoid filler words.** "Actually", "really", "just", "basically" — cut them.

## Links & socials

- External socials block lives in `_includes/identity.html` (home only).
- Current socials: X, Instagram, GitHub, LinkedIn, Goodreads, RSS. Do not add others without asking.
- **Contact links use `mailto:` wrapped in `onclick="return confirm(...)"`** in both `_includes/topbar.html` and `_includes/footer.html`. Preserve the confirm dialog — it's intentional friction to prevent accidental mail-app launches.
- **Email address:** `demirbyilmaz@gmail.com` (not demiculus@).

## Content rules

- **No horizontal rules (`---`) inside essay bodies.** They render as `<hr>` and look out of place. Section breaks use `###` headings instead.
- **Games section in about.md is sorted newest-first.** Add new entries at the top, not the bottom.

## Eats logging

When asked to add food to the eats database (e.g. "Add 100gr of honey to eats database"), follow `_docs/eats.md`.

## Verification

After any UI change, verify via `preview_*` tools (not manual browser). Specifically:
1. `preview_eval` to fetch the rendered HTML or query computed styles.
2. `preview_screenshot` for visual confirmation.
3. `preview_snapshot` for text/structure checks.

Remember: if computed styles don't match the CSS file, it's browser caching. Force-reload with the `?v=` query string or hard-reload.

## Essay metadata conventions (post-migration)

- `description`, `created`, `updated` live in each essay's front matter — not in `_data/essays.yml`.
- `_data/essays.yml` holds only slug+title, for home-page ordering (first 6 shown) and feed.xml.
- `_layouts/default.html` renders `Created ... · Updated ...` automatically when the fields are present.
- The "is this an essay?" predicate is two filters: `where_exp: "p", "p.description" | where_exp: "p", "p.kind != 'collection'"`. GitHub Pages `where_exp` accepts one comparison, so `and` inside it fails the build. Pages without a description are not essays. Pages with `kind: collection` are collections: they appear on `/collections/` and not on `/essays/`, the home list, or "Read more."
- If you add a non-essay page, do NOT give it a `description:` in front matter (or it'll show up in essay lists) unless it is a collection.
