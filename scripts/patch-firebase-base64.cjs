// Firestore decodes Bytes with String.fromCharCode.apply(null, bigArray), which overflows the
// Hermes stack for files over ~100 KB ("Maximum call stack size exceeded"). Decode in slices instead.
const fs = require('fs');
const path = require('path');

const dir = path.join(__dirname, '..', 'node_modules', '@firebase', 'firestore', 'dist');
const needle = 'String.fromCharCode.apply(null, ';
let patched = 0;
if (fs.existsSync(dir)) {
  for (const name of fs.readdirSync(dir)) {
    if (!/^common-.*\.(rn\.js|esm\.js|cjs\.js|node\.mjs|node\.cjs\.js)$/.test(name)) continue;
    const file = path.join(dir, name);
    const source = fs.readFileSync(file, 'utf8');
    const match = /return String\.fromCharCode\.apply\(null,\s*(?:\/\/[^\n]*\n\s*)*(\w+\.decodeStringToByteArray\(\w+, \w+\))\);/.exec(source);
    if (!match || source.includes('__marchixSafeFromCharCode')) continue;
    const replacement = `return (function __marchixSafeFromCharCode(a){var s="";for(var i=0;i<a.length;i+=8192)s+=String.fromCharCode.apply(null,a.slice(i,i+8192));return s})(${match[1]});`;
    fs.writeFileSync(file, source.replace(match[0], replacement));
    patched++;
  }
}
console.log(`patch-firebase-base64: ${patched} file(s) patched`);
