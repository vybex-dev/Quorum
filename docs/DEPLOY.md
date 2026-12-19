# Publishing Quorum for free

Quorum is a static site: there is nothing to build and no server. Any host that serves files works. Two free options:

## Vercel

1. Put the folder in a GitHub repository (see the GitHub steps below, up to `git push`).
2. On vercel.com, sign in with GitHub, choose **Add New → Project** and pick the repository.
3. Framework Preset: **Other**. Leave Build Command and Install Command empty. Output Directory: `.` (a dot). Press **Deploy**.
4. The site is at `https://YOUR-PROJECT.vercel.app`. Every `git push` redeploys it.

Without GitHub: run `npx vercel --prod` in this folder and answer the prompts the same way. `vercel.json` already makes sure `.wasm` files are served with the right type.

## GitHub Pages

1. Create an empty public repository named `quorum` on github.com.
2. In this folder:

       git init -b main
       git add .
       git commit -m "Initial commit"
       git remote add origin https://github.com/YOUR-USERNAME/quorum.git
       git push -u origin main

3. In the repository: **Settings → Pages → Deploy from a branch**, branch `main`, folder `/ (root)`, Save.
4. After a minute or two the site is at `https://YOUR-USERNAME.github.io/quorum/`.

(The empty `.nojekyll` file in the project root tells GitHub Pages not to process the files. Keep it.)

## Checking it works

Open the site, wait two seconds and confirm the tick counter at the bottom of the page is climbing. Then set **Agents** to 3000 under "Shape the universe" and press Restart: the page should say *Engine: Rust / WebAssembly*. If it does not, the `.wasm` file is probably being served with the wrong type.
