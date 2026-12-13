// Downloads a file using Node.js's own TLS, for old Windows versions whose
// built-in TLS can't reach modern servers (PowerShell fails with
// "Could not create SSL/TLS secure channel").
// Usage: node scripts\download.js <url> <output file>
// Runs on Node.js 13.14: no ?. or ??, built-in modules only.
var https = require('https');
var http = require('http');
var fs = require('fs');
var url = process.argv[2];
var out = process.argv[3];
if (!url || !out) {
  console.error('Usage: node scripts\\download.js <url> <output file>');
  process.exit(1);
}
function get(u, redirects) {
  var lib = u.indexOf('https:') === 0 ? https : http;
  lib.get(u, function (res) {
    if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
      res.resume();
      if (redirects > 10) { console.error('Too many redirects'); process.exit(1); }
      return get(new URL(res.headers.location, u).toString(), redirects + 1);
    }
    if (res.statusCode !== 200) { console.error('HTTP ' + res.statusCode); process.exit(1); }
    var file = fs.createWriteStream(out);
    res.pipe(file);
    file.on('finish', function () { console.log('Saved ' + out); });
  }).on('error', function (e) { console.error('Download failed: ' + e.message); process.exit(1); });
}
get(url, 0);
