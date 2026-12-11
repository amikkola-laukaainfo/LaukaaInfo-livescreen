const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');
const crypto = require('crypto');

console.log('--- LaukaaInfo Build Script ---');

async function runBuild() {
    // Generate a build version (hash of current time)
    const buildVersion = crypto.createHash('md5').update(Date.now().toString()).digest('hex').substring(0, 8);
    console.log(`Build Version: ${buildVersion}`);

    // 1. Asennetaan paketit devDependencies-osioon (jos ei jo asennettu)
console.log('1. Tarkistetaan ja asennetaan minifiintipaketit... (Tämä voi kestää hetken)');
// try {
//     execSync('npm install --no-save terser clean-css html-minifier-terser', { stdio: 'ignore' });
// } catch (e) {
//     console.log('Pakettien asennuksessa tapahtui virhe, mutta yritetään jatkaa.');
// }

const Terser = require('terser');
const CleanCSS = require('clean-css');
const minifyHtml = require('html-minifier-terser').minify;

// 2. Luodaan tai tyhjennetään dist-kansio
const distDir = path.join(__dirname, 'dist');
if (fs.existsSync(distDir)) {
    fs.rmSync(distDir, { recursive: true, force: true });
}
fs.mkdirSync(distDir);
fs.writeFileSync(path.join(distDir, '.nojekyll'), '');

// 2.5 Suoritetaan tietämysgraafin rakentaminen ja yritysdatan modularisointi
console.log('1.4 Rakennetaan tietämysgraafi...');
try {
    execSync('node build_graph.js', { stdio: 'inherit' });
} catch (e) {
    console.error('Virhe graafin rakentamisessa:', e.message);
}

console.log('1.5 Modularisoidaan profilointidata...');
try {
    execSync('node split_data.js', { stdio: 'inherit' });
} catch (e) {
    console.error('Virhe datan modularisoinnissa:', e.message);
}

console.log('1.55 Generoidaan tietokortit.html -nostosivu...');
try {
    execSync('node generate_tietokortit.js', { stdio: 'inherit' });
} catch (e) {
    console.error('Virhe tietokortit.html generoinnissa:', e.message);
}

console.log('1.6 Generoidaan sitemap...');
try {
    execSync('node generate_sitemap.js', { stdio: 'inherit' });
} catch (e) {
    console.error('Virhe sitemapin generoinnissa:', e.message);
}

// 3. Kopioidaan tiedostot
console.log('2. Kopioidaan tiedostot dist-kansioon...');
function copyRecursive(src, dest) {
    const entries = fs.readdirSync(src, { withFileTypes: true });
    for (const entry of entries) {
        // Ohitetaan nämä tiedostot ja kansiot
        if (['node_modules', '.git', 'dist', 'build.js', 'package.json', 'package-lock.json'].includes(entry.name)) continue;
        // Ohitetaan turhat/kehitysaikaiset kansiot
        if (['scratch', 'backup', 'temp_backup', '__pycache__'].includes(entry.name)) continue;
        // Ohitetaan kehitysaikaiset tiedostotyypit
        if (entry.name.endsWith('.md')) continue;
        if (entry.name.endsWith('.sql')) continue;
        if (entry.name.endsWith('.py')) continue;
        if (entry.name.endsWith('.ps1')) continue;
        if (entry.name.endsWith('.bat')) continue;
        if (entry.name.endsWith('.csv') && !['tarinakartta_data.csv', 'muistokartta_data.csv'].includes(entry.name)) continue;
        if (entry.name.endsWith('.bak')) continue;

        const srcPath = path.join(src, entry.name);
        const destPath = path.join(dest, entry.name);
        if (srcPath === path.join(__dirname, 'wonderin', 'store')) continue;

        if (entry.isDirectory()) {
            fs.mkdirSync(destPath, { recursive: true });
            copyRecursive(srcPath, destPath);
        } else {
            fs.copyFileSync(srcPath, destPath);
        }
    }
}
copyRecursive(__dirname, distDir);

// 4. Minifioidaan kaikki JS, CSS ja HTML -tiedostot dist-kansiossa
console.log('3. Aloitetaan obfuskointi/minifiointi (JS, CSS, HTML)...');

const assetMap = {};

        function sleepSync(ms) {
            try {
                Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
            } catch (e) {
                const start = Date.now();
                while (Date.now() - start < ms) {}
            }
        }

        function renameSyncWithRetry(oldPath, newPath, retries = 5, delay = 200) {
            for (let i = 0; i < retries; i++) {
                try {
                    if (fs.existsSync(newPath)) {
                        fs.unlinkSync(newPath); // Ensure target is not locked
                    }
                    fs.renameSync(oldPath, newPath);
                    return;
                } catch (e) {
                    if (i === retries - 1) throw e;
                    sleepSync(delay);
                }
            }
        }

        async function minifyAndVersionFolder(dir) {
            const entries = fs.readdirSync(dir, { withFileTypes: true });
            for (const entry of entries) {
                const fullPath = path.join(dir, entry.name);

                if (entry.isDirectory()) {
                    // Älä minifioi kuvakansioita tai valmiiksi koottuja Vite-sovelluksia turhaan
                    if (entry.name !== 'icons' && entry.name !== 'drive_cache' && entry.name !== 'lomakkeet' && entry.name !== 'tapahtumailmoitus' && entry.name !== 'yritysportaali') {
                        await minifyAndVersionFolder(fullPath);
                    }
                } else {
                    if (entry.name.endsWith('.js') && entry.name !== 'sw.js') {
                        console.log(' -> Minifioidaan ja versioidaan JS:  ' + entry.name);
                        try {
                            const content = fs.readFileSync(fullPath, 'utf8');
                            const result = await Terser.minify(content, { compress: true, mangle: true });
                            if (result.error) throw result.error;
                            const newName = entry.name.replace('.js', `.${buildVersion}.js`);
                            const newPath = path.join(dir, newName);
                            fs.writeFileSync(newPath, result.code, 'utf8');
                            if (fullPath !== newPath) fs.unlinkSync(fullPath);
                            assetMap[entry.name] = newName;
                        } catch (e) {
                            console.error(' Virhe JS-tiedostossa: ' + entry.name, e.message);
                        }
                    } else if (entry.name.endsWith('.css')) {
                        console.log(' -> Minifioidaan ja versioidaan CSS: ' + entry.name);
                        try {
                            const content = fs.readFileSync(fullPath, 'utf8');
                            const result = new CleanCSS().minify(content);
                            if (result.errors && result.errors.length > 0) throw new Error(result.errors.join('\n'));
                            const newName = entry.name.replace('.css', `.${buildVersion}.css`);
                            const newPath = path.join(dir, newName);
                            fs.writeFileSync(newPath, result.styles, 'utf8');
                            if (fullPath !== newPath) fs.unlinkSync(fullPath);
                            assetMap[entry.name] = newName;
                        } catch (e) {
                            console.error(' Virhe CSS-tiedostossa: ' + entry.name, e.message);
                        }
                    } else if (entry.name.endsWith('.html')) {
                        console.log(' -> Minifioidaan HTML: ' + entry.name);
                        try {
                            const content = fs.readFileSync(fullPath, 'utf8');
                            const result = await minifyHtml(content, {
                                collapseWhitespace: true,
                                removeComments: true,
                                minifyCSS: true,
                                minifyJS: true,
                                decodeEntities: false
                            });
                            fs.writeFileSync(fullPath, result, 'utf8');
                        } catch (e) {
                            let msg = e.message;
                            if (msg.length > 200) msg = msg.substring(0, 200) + '... (trunkoitu)';
                            console.error(' Virhe HTML-tiedostossa: ' + entry.name, msg);
                        }
                    }
                }
                // Allow Garbage Collection to run and prevent memory exhaustion
                await new Promise(resolve => setTimeout(resolve, 5));
            }
        }

await minifyAndVersionFolder(distDir);

// 4.5 Generoidaan premium-yritysten staattiset sivut
try {
    const { generatePremiumPages } = require('./generate_premium.js');
    generatePremiumPages();
} catch (e) {
    console.error('Virhe premium-sivujen generoinnissa:', e.message);
}

// 5. Päivitetään HTML-tiedostojen viittaukset ja luodaan version.json
console.log('4. Päivitetään viittaukset HTML-tiedostoihin...');

function updateReferences(dir) {
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            if (entry.name !== 'lomakkeet' && entry.name !== 'tapahtumailmoitus' && entry.name !== 'yritysportaali') {
                updateReferences(fullPath);
            }
        } else if (entry.name.endsWith('.html')) {
            let content = fs.readFileSync(fullPath, 'utf8');
            
            // 4.6 Pakotetaan HTML-tiedostoihin erittäin tiukat selaimen välimuistin ohitukset
            const noCacheMeta = '<meta http-equiv="Cache-Control" content="no-cache, no-store, must-revalidate"><meta http-equiv="Pragma" content="no-cache"><meta http-equiv="Expires" content="0">';
            if (!content.includes('must-revalidate')) {
                // Toimii sekä tavallisen että minifioidun HTML:n kanssa
                content = content.replace(/<head>/i, '<head>' + noCacheMeta);
            }
            
            for (const [oldName, newName] of Object.entries(assetMap)) {
                // Korvataan vain paikalliset viittaukset – ei CDN/https-URLeja.
                // Tarkistetaan jokainen match: jos sitä edeltää https://-alkuinen URL, jätetään koskematta.
                const escapedOld = oldName.replace(/\./g, '\\.').replace(/\[/g, '\\[').replace(/\]/g, '\\]');
                content = content.replace(new RegExp('(["\'/]|\\.\\.\\/)' + escapedOld + '(["\'\\?])', 'g'), (match, pre, post, offset) => {
                    // Katso takaisin viimeisimmän lainausmerkin jälkeinen teksti
                    const before = content.substring(Math.max(0, offset - 300), offset);
                    const lastQ = Math.max(before.lastIndexOf('"'), before.lastIndexOf("'"));
                    const urlStart = lastQ >= 0 ? before.substring(lastQ + 1) : before;
                    if (/^https?:\/\//.test(urlStart)) return match; // CDN-URL, ei kosketa
                    return pre + newName + post;
                });
            }
            fs.writeFileSync(fullPath, content);
        } else if (entry.name === 'sw.js') {
            let content = fs.readFileSync(fullPath, 'utf8');
            for (const [oldName, newName] of Object.entries(assetMap)) {
                const regex = new RegExp(`(["'\\/]|\\.\\.\\/)${oldName}(["'\\?])`, 'g');
                content = content.replace(regex, `$1${newName}$2`);
            }
            fs.writeFileSync(fullPath, content);
        }
    }
}

updateReferences(distDir);

// 4.5 Kopioidaan Wonderin Store (myyntisivusto/dist tai wonderin/store) suoraan dist/wonderin/store -kansioon ilman uudelleenversiointia
const wonderinStoreDist = 'D:\\Sovelluskehitys\\Wonderin\\myyntisivusto\\dist';
const fallbackStoreDir = path.join(__dirname, 'wonderin', 'store');
const destStoreDir = path.join(distDir, 'wonderin', 'store');
try {
    let copied = false;
    if (fs.existsSync(wonderinStoreDist)) {
        try {
            console.log('4.5 Kopioidaan Wonderin Store (myyntisivusto/dist) -> dist/wonderin/store/...');
            fs.mkdirSync(destStoreDir, { recursive: true });
            fs.cpSync(wonderinStoreDist, destStoreDir, { recursive: true, force: true });
            copied = true;
        } catch (_) {
            // Sandbox voi estää workspace-ulkoisen polun; käytetään paikallista wonderin/store-kopiota
        }
    }
    if (!copied && fs.existsSync(fallbackStoreDir)) {
        console.log('4.5 Kopioidaan Wonderin Store (wonderin/store) -> dist/wonderin/store/...');
        fs.mkdirSync(destStoreDir, { recursive: true });
        fs.cpSync(fallbackStoreDir, destStoreDir, { recursive: true, force: true });
    }
} catch (storeCopyErr) {
    console.warn('⚠ Wonderin Store -kopiointi ohitettiin:', storeCopyErr.message);
}

// Luodaan version.json sw.js:lle ja frontendille
fs.writeFileSync(path.join(distDir, 'version.json'), JSON.stringify({ version: buildVersion, date: new Date().toISOString() }, null, 2));

// Päivitetään sw.js tiedoston sisäinen versio, jotta laitteet osaavat ladata uuden välimuistin!
for (const swRel of ['sw.js', path.join('mini', 'sw.js')]) {
    const swPath = path.join(distDir, swRel);
    if (fs.existsSync(swPath)) {
        let swContent = fs.readFileSync(swPath, 'utf8');
        swContent = swContent.replace(/const VERSION = ['"].*?['"];/, `const VERSION = '${buildVersion}';`);
        fs.writeFileSync(swPath, swContent);
    }
}

console.log('\n======================================================');
console.log('✓ VALMIS! Tuotantoversio on nyt koottu kansioon: dist/');
console.log('Versio: ' + buildVersion);
console.log('Voit viedä "dist"-kansion sisällön turvallisesti julkiselle palvelimellesi.');
console.log('======================================================\n');
}

runBuild();
