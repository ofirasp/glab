'use strict';
const fs=require('fs');require('./pdf-chord-alignment.js');const planner=require('./pdf-sync-preparation.js');
try{const raw=fs.readFileSync(0,'utf8');if(raw.length>2_000_000)throw Error('This sheet is too large for automatic sync. Use Manual Follow.');process.stdout.write(JSON.stringify(planner.prepare(JSON.parse(raw))));}
catch(error){process.stderr.write(error.message||'Could not prepare PDF sync.');process.exitCode=1;}
