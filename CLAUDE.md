# Orgcharter

The whole app is `index.html`: styles, markup and script, with no build step and no dependencies.

- **Find code** by section: `grep -n '/\* -----' index.html` lists the script's sections. Some lines run to 900 characters, so pipe reads through `cut -c1-300`.
- **Model code** sits between `/*core*/` and `/*endcore*/` and never touches the page. `tests/core.js` exports every top-level function and const in it, so put logic there to make it testable.
- **Test** with `node --test tests/*.test.js`. `tests/page.test.js` drives the real page in the installed Edge or Chrome (`BROWSER` names another one); extend it and `tests/sample.js` for anything that shows on screen. `PAGE=<file>` runs it against another copy of the page.
- **Add an HR field** in `HR_FIELDS` (last), which covers the workbook column, change tracking, clearing and kept sessions. Then read it in `readHR`, add it to `HR_KEEP` so updates offer it, and label it in `LBL` in `drawHR`.
- **Sample data is made up.** Real names, HR IDs and HR extracts stay out of the repo.
