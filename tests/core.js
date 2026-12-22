// Loads the planner's model from index.html: everything between /*core*/ and /*endcore*/, which never touches the page.
// Every top-level function and const in that block is returned by name.
const fs = require('node:fs');
const path = require('node:path');

const src = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const start = src.indexOf('/*core*/'), end = src.indexOf('/*endcore*/');
if (start < 0 || end < start) throw new Error('index.html has no /*core*/ ... /*endcore*/ block');
const code = src.slice(start, end);
const names = [...code.matchAll(/^(?:function|const) (\w+)/gm)].map(m => m[1]);

const core = new Function(code + `\nreturn {${names.join(',')}};`)();

// The page reads and writes charts as workbook sheets. For tests, the same as CSV text, which is easier to read.
const toDoc = (text, name) => core.tableToDoc(core.parseCSV(text), name);
const toCSV = doc => { const { head, rows } = core.orgTable(doc), q = v => /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; return [head, ...rows].map(r => r.map(q).join(',') + '\n').join(''); };

module.exports = { ...core, toDoc, toCSV };
