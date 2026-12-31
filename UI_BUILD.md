# UI stylesheet

The app is a static site. Tailwind 3 utilities are generated at development time, not in the browser, to avoid runtime class compilation.

After changing utility classes in index.html, cloud-profiles.js or category-library.js, regenerate the committed stylesheet:

```sh
npm exec --yes --package=tailwindcss@3.4.17 -- tailwindcss -i tailwind-input.css -o tailwind-static.css --content './index.html,./cloud-profiles.js,./category-library.js,./saved-discovery.js' --minify
```

No Node build or added production service is required on Vercel.
