/** Makes public/prodraw-voice-setup.bat (one file: setup + the voice helper inside it). */
const fs = require('node:fs');
const path = require('node:path');
const dir = path.join(__dirname, '..');
const bat = fs.readFileSync(path.join(dir, 'voice-helper/setup.bat.in'), 'utf8');
const py = fs.readFileSync(path.join(dir, 'voice-helper/prodraw_voice.py'), 'utf8');
const out = (bat + py).replace(/\r?\n/g, '\r\n');
fs.writeFileSync(path.join(dir, 'public/prodraw-voice-setup.bat'), out);
console.log('public/prodraw-voice-setup.bat', out.length, 'bytes');
