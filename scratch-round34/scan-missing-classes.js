// Find utility classes referenced by the HTML/JS but absent from the
// compiled stylesheets. Approximate: regex extraction, escaped-selector match.
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');

const tailwind = fs.readFileSync(path.join(root, 'static', 'tailwind.css'), 'utf8');
const appcss = fs.readFileSync(path.join(root, 'static', 'app.css'), 'utf8');
const css = tailwind + '\n' + appcss;

const files = ['app.html', 'index.html', 'features.html', 'analytics_dashboard.html']
  .filter(f => fs.existsSync(path.join(root, f)))
  .map(f => path.join(root, f));
for (const f of fs.readdirSync(path.join(root, 'static'))) {
  if (f.endsWith('.js')) files.push(path.join(root, 'static', f));
}

const classes = new Set();
for (const file of files) {
  const src = fs.readFileSync(file, 'utf8');
  const patterns = [
    /class="([^"]+)"/g,
    /class='([^']+)'/g,
    /className\s*=\s*`([^`]+)`/g,
    /className\s*=\s*'([^']+)'/g,
    /className\s*=\s*"([^"]+)"/g,
    /classList\.(?:add|remove|toggle)\(([^)]*)\)/g,
  ];
  for (const re of patterns) {
    let m;
    while ((m = re.exec(src))) {
      const raw = m[1].replace(/['"`]/g, ' ');
      for (const token of raw.split(/\s+/)) {
        if (!token || token.includes('$') || token.includes('{')) continue;
        classes.add(token);
      }
    }
  }
}

// Escape a class name the way Tailwind escapes it inside a CSS selector,
// then escape it again for use inside a RegExp.
function selectorFor(cls) {
  const cssEscaped = cls.replace(/([\\!"#$%&'()*+,.\/:;<=>?@[\]^`{|}~])/g, '\\$1');
  const regexEscaped = cssEscaped.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp('\\.' + regexEscaped + '(?![\\w-])');
}

const missing = [];
for (const cls of [...classes].sort()) {
  if (!selectorFor(cls).test(css)) missing.push(cls);
}
console.log('Referenced classes:', classes.size);
console.log('Missing from compiled CSS:', missing.length);
console.log(missing.join('\n'));
