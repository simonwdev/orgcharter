// Loads the planner's model from index.html: everything between /*core*/ and /*endcore*/, which never touches the page.
// Every top-level function and const in that block is returned by name.
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = src.indexOf('/*core*/'), end = src.indexOf('/*endcore*/');
if (start < 0 || end < start) throw new Error('index.html has no /*core*/ ... /*endcore*/ block');
const code = src.slice(start, end);
const names = [...code.matchAll(/^(?:function|const) (\w+)/gm)].map(m => m[1]);

module.exports = new Function(code + `\nreturn {${names.join(',')}};`)();
