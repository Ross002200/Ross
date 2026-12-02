// Arayüz core.js'i tarayıcıda da kullanır: src/core.js → public/core.js.
import fs from "node:fs";
for(const f of ["core.js","dazai.js","harcama.js","piyasa.js","varlik.js","yatirim.js"])fs.copyFileSync(new URL("../src/"+f,import.meta.url),new URL("../public/"+f,import.meta.url));
for(const f of ["index.html","app.js","giris.html"])if(!fs.existsSync(new URL("../public/"+f,import.meta.url)))console.warn("Eksik: public/"+f);
console.log("public/ altına core, dazai, harcama, piyasa, varlik, yatirim kopyalandı.");
