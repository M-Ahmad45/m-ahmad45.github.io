Personal site: projects and posts. Plain HTML on GitHub Pages, no packages to install.

## Adding stuff

Double-click `start-admin.cmd` (needs Node). It opens the admin panel at
http://localhost:4545/_admin/ and shows the real site at http://localhost:4545/.

- Saving rebuilds the pages on your machine. Nothing goes online until you use the Publish tab.
- Drafts live in `_drafts/`, which git ignores.
- Deleted things go to `_trash/`, which git also ignores.

## Where things are

- `_content/` is the source. Posts and projects are Markdown files.
- `_admin/` is the panel and the page generator.
- `assets/style.css` is the site's look.
- `index.html`, `404.html`, `feed.xml`, `blog/`, `projects/` and `about/` are generated. Don't edit
  them by hand, they get overwritten.

To rebuild without the panel: `node _admin/build.js`
