# AI.ROBOTECH website preview

Public preview: **https://emirpolat-fext.github.io/ai-robotech-preview/**

This repository holds the preview of the AI.ROBOTECH website with its blog, deliverables and newsletter
sign-up. It is separate from the live site: nothing here is published on ai-robotech.eu.

| Address | What it is |
| --- | --- |
| `…/#en-blog` | Blog list |
| `…/en/blog/<article>/` | An article's own page. Use this address to share an article (LinkedIn, email). |
| `…/#en-plan/deliverables` | Deliverables in *Plan & results* |
| `…/admin/` | Content editor for the project team |
| `…/email/newsletter.html` | Newsletter email template |

## What is where

| Folder | Content | Who changes it |
| --- | --- | --- |
| `content/posts/` | Blog articles, one JSON file each, all languages in it | Team, through the content editor |
| `content/deliverables/` | Public documents | Team, through the content editor |
| `content/media/`, `content/documents/` | Uploaded pictures and files | Content editor |
| `config/site.json` | Site address and the newsletter service address | Maintainer |
| `site/` | The built website (code, styles, fonts). Not edited by hand. | Maintainer, when the website code changes |
| `admin/` | Content editor ([Sveltia CMS](https://sveltiacms.app)) and its settings | Maintainer |
| `email/` | Newsletter email template and its images | Team, for each issue |
| `newsletter-service/` | Sign-up service between the form and Brevo | Maintainer |
| `tools/` | Content build, checks, local server | Maintainer |
| `.github/workflows/publish.yml` | Builds and publishes the preview after every change | Maintainer |

## Content editor (for the team)

Open **https://emirpolat-fext.github.io/ai-robotech-preview/admin/**.

### Getting access (once)

1. The repository owner adds you as a collaborator: GitHub → this repository → *Settings → Collaborators → Add people*.
   Accept the invitation from the email GitHub sends.
2. Sign in to the editor with a GitHub token:
   GitHub → *Settings → Developer settings → Personal access tokens → Tokens (classic) → Generate new token (classic)*.
   Tick only **`public_repo`**, set an expiry date, create it and paste it in the editor's *Sign in with token*.
   (Fine-grained tokens do not work here, because this repository belongs to a personal account.)
   Keep the token private; delete it in GitHub when you no longer need it.

"Sign in with GitHub" (no token) needs a small sign-in service first: deploy the
[Sveltia CMS Authenticator](https://github.com/sveltia/sveltia-cms-auth) on Cloudflare, register a GitHub OAuth app for it,
and put its address in `admin/config.yml` under `backend: base_url`.

### Writing an article

1. *Blog articles → New*. Fill in at least the English **Title**, **Summary**, **Date** and **Text**.
   Other languages are optional; until they are filled in, readers of those languages see the English text with a short note.
2. **Cover picture** (optional): upload a JPG or PNG, at least 1200 px wide. Cards show it at 3:2, the article page at 16:9,
   cut to fit, never stretched. Write what the picture shows in **Cover description (alt text)**.
   Without a cover, the project's default picture is used when the article is shared.
3. **Visibility: Draft** and *Save*. The draft is stored but is **not** on the website. The editor's preview pane shows the text as you write.
4. To publish, set **Visibility: Published** and *Save*. About one to two minutes later the article is in the blog list,
   on its own page and in the share preview. To follow it: repository → *Actions → Publish the preview*.
5. To change a published article, edit it and *Save* again. The list, the article page and the share preview all come from the same entry.
   To take it off the website, set it back to Draft.

**Sample articles.** Five articles are made-up examples that show how the blog looks with more content
(*Sample article* is ticked). The site marks them "Sample" on the card and on the article page. Delete them, or untick
*Sample article* and rewrite them, once real articles are published. The Vienna kick-off article is real.

The address of an article is made from its title when it is first saved (for example `kick-off-meeting-in-vienna`).
It does not change later, so shared links keep working.

Note: this repository is public, so the files of drafts can be read on GitHub by anyone who looks for them.
They are never on the website. Write nothing in a draft that must stay confidential.

### Sharing on LinkedIn

Each card has a LinkedIn button, and each article page has *Share on LinkedIn* and *Copy link*. They share the article's own
address (`…/en/blog/<article>/`), whose page carries the title, summary and cover for the preview card.
LinkedIn keeps a preview for a few days. After changing a published article's title or cover, refresh it with the
[LinkedIn Post Inspector](https://www.linkedin.com/post-inspector/).

### Deliverables

*Deliverables → New*: title, document code (for example D2.1), short description, date, and either an uploaded **File** (PDF)
or a **Link** (for example Zenodo). Only entries set to **Published** are shown, and only approved documents should be.
Until there is one, the section says that no approved deliverables have been published yet.

## Newsletter

### Sign-up form

The form on the home page and the blog sends the address to the **newsletter service** (`newsletter-service/`), never to a
mail provider directly, so no key is in the website. The service asks Brevo to send a confirmation email (double opt-in);
the address is added to the list only after the person clicks the link in it. The form shows success only when the service
answers that the confirmation email is on its way.

**Not set up yet.** Until it is, `config/site.json` has an empty `newsletter.endpoint` and the form says that sign-up is not
open and that the address was not saved. To set it up:

1. Brevo account of the project. Create a list (for the preview a separate **test list**, e.g. "AI.ROBOTECH preview test").
2. In Brevo, create a double opt-in template from `email/confirm.html` (it contains `{{ doubleoptin }}`, the confirmation link).
3. Brevo → *SMTP & API → API keys*: create a key for this service only.
4. Cloudflare account: inside `newsletter-service/`, set `BREVO_LIST_ID`, `BREVO_DOI_TEMPLATE_ID` and `CONFIRMED_URL`
   in `wrangler.toml`, then run `npx wrangler secret put BREVO_API_KEY` and `npx wrangler deploy`.
5. Put the service address in `config/site.json`:
   `"newsletter": { "endpoint": "https://ai-robotech-newsletter.<account>.workers.dev/subscribe" }` and commit.
6. Test with your own address: sign up, confirm, receive a test issue, unsubscribe with the link in it.
7. Add the newsletter to the privacy notice (what is stored, Brevo as processor, how to unsubscribe) before the form is used publicly.

Unsubscribing is handled by Brevo through the `{{ unsubscribe }}` link in every issue.

### Email template

`email/newsletter.html` is the template for each issue, filled in with the Vienna kick-off as an example.
For a new issue: copy it (or paste it into Brevo's HTML editor), change the parts marked `EDIT` (issue and date, main story,
button link, optional short news) and keep the logo, EU funding text and unsubscribe link. Send a test to yourself before
sending to the list. The images are loaded from this site (`email/logo.png`, `email/eu-cofunded.png`); when the blog moves to
ai-robotech.eu, replace the preview address in the links and images.

## Publishing

Every commit on `main` (a save in the editor, or a change by the maintainer) runs `.github/workflows/publish.yml`:

1. `node tools/test-content.mjs` and `node newsletter-service/test.mjs` check the build and the sign-up service.
2. `node tools/build-content.mjs --out _site` builds the site with **published entries only**: drafts, and pictures or files used
   only by drafts, are left out. Entries with a missing English title, summary or date are left out with a warning in the log.
3. The result is pushed to the `gh-pages` branch, which GitHub Pages serves.

## Working on it locally

Needs Node.js 22.

```
node tools/test-content.mjs
node tools/build-content.mjs --site-url http://localhost:3300/ai-robotech-preview/
node tools/serve.mjs            # http://localhost:3300/ai-robotech-preview/
```

`site/` is a build of the website code (Reflex). When the website's design or code changes, it is rebuilt from that code
and copied here as a whole; content changes never need this.
