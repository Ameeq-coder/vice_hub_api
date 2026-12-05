const http = require('http');

const mods = [
  'meta', 'config', 'chapters', 'catalogue', 'discover',
  'relationships', 'map', 'nostalgia', 'side_missions'
];

let ok = 0, fail = 0, done = 0;

for (const m of mods) {
  http.get('http://localhost:3000/api/' + m + '?limit=1', (res) => {
    let d = '';
    res.on('data', (c) => { d += c; });
    res.on('end', () => {
      try {
        const j = JSON.parse(d);
        console.log('OK   ' + m.padEnd(15) + ' -> total=' + j.total + ' | has_more=' + j.has_more);
        ok++;
      } catch (e) {
        console.log('FAIL ' + m.padEnd(15) + ' -> invalid json');
        fail++;
      }
      done++;
      if (done === mods.length) printResult();
    });
  }).on('error', () => {
    console.log('FAIL ' + m.padEnd(15) + ' -> connection error');
    fail++;
    done++;
    if (done === mods.length) printResult();
  });
}

function printResult() {
  console.log('\nRESULT: ' + ok + ' OK, ' + fail + ' FAIL (out of ' + mods.length + ' modules)');
}
