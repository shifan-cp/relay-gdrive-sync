import {mkdirSync,copyFileSync} from 'node:fs'
mkdirSync('dist',{recursive:true})
for(const file of ['index.html','app.mjs','plan.mjs','jobs.mjs','transfer.mjs','folders.mjs','manifest.webmanifest','sw.js','192.png','512.png','README.md','privacy.html','terms.html','_headers'])copyFileSync(file,'dist/'+file)
