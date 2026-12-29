const fs = require('fs');
const path = require('path');
const assert = require('assert');

console.log('--- Running Sentinel Music Desktop Asset & Config Tests ---');

// 1. Проверяем package.json
const pkgPath = path.join(__dirname, '..', 'package.json');
assert.ok(fs.existsSync(pkgPath), 'package.json должен существовать');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
assert.strictEqual(pkg.name, 'sentinel-music-desktop', 'Имя пакета должно быть sentinel-music-desktop');
assert.ok(/^\d+\.\d+\.\d+$/.test(pkg.version), 'Версия пакета должна быть семантической версией');
assert.ok(pkg.scripts && pkg.scripts.build, 'Скрипт build должен быть определен в package.json');
console.log('✓ package.json валиден');

// 2. Проверяем tauri.conf.json
const confPath = path.join(__dirname, '..', 'src-tauri', 'tauri.conf.json');
assert.ok(fs.existsSync(confPath), 'tauri.conf.json должен существовать');
const conf = JSON.parse(fs.readFileSync(confPath, 'utf8'));
assert.strictEqual(conf.productName, 'Sentinel Music', 'productName должен быть "Sentinel Music"');
assert.strictEqual(conf.identifier, 'com.sentinelmusic.desktop', 'identifier должен быть "com.sentinelmusic.desktop"');
assert.ok(conf.bundle && conf.bundle.icon, 'bundle.icon должен быть задан');
console.log('✓ tauri.conf.json валиден');

// 3. Проверяем наличие всех иконок, указанных в tauri.conf.json
conf.bundle.icon.forEach((iconRel) => {
    const iconPath = path.join(__dirname, '..', 'src-tauri', iconRel);
    assert.ok(fs.existsSync(iconPath), `Иконка ${iconRel} должна существовать`);
});
console.log(`✓ Все ${conf.bundle.icon.length} иконки бандла присутствуют на диске`);

// 4. Проверяем наличие фронтенд-ассетов
const frontendDir = path.join(__dirname, '..', 'frontend');
assert.ok(fs.existsSync(frontendDir), 'Папка frontend должна присутствовать в репозитории');

const requiredFiles = [
    'index.html',
    'login.html',
    'js/app.js',
    'facade/index.js',
    'facade/runtime.js',
    'facade/primitives.js',
    'themes/catalog.json',
    'themes/obsidian-glass/theme.json',
    'themes/obsidian-glass/css/variables.css',
    'themes/obsidian-glass/css/login.css',
    'themes/obsidian-glass/css/player.css',
    'themes/obsidian-glass/css/modals.css',
    'themes/obsidian-glass/css/tracklist.css',
    'themes/obsidian-glass/components/auth/login.html',
    'themes/obsidian-glass/components/views/tracks.html',
    'themes/obsidian-glass/components/views/playlists.html',
    'js/loginApp.js',
    'img/logo.png'
];

requiredFiles.forEach((rel) => {
    const filePath = path.join(frontendDir, rel);
    assert.ok(fs.existsSync(filePath), `Файл ${rel} должен существовать во frontend/`);
    const stat = fs.statSync(filePath);
    assert.ok(stat.size > 0, `Файл ${rel} не должен быть пустым`);
});
console.log('✓ Критичные файлы фронтенда проверены и не пусты');

// 5. Проверяем валидность HTML-структуры и подключение скриптов
const indexHtml = fs.readFileSync(path.join(frontendDir, 'index.html'), 'utf8');
assert.ok(indexHtml.includes('Sentinel Music'), 'index.html должен содержать название Sentinel Music');
assert.ok(indexHtml.includes('js/app.js'), 'index.html должен подключать app.js');

const loginHtml = fs.readFileSync(path.join(frontendDir, 'login.html'), 'utf8');
assert.ok(loginHtml.includes('login-card') || loginHtml.includes('login-container') || loginHtml.includes('Sentinel Music'), 'login.html должен содержать экран входа');
console.log('✓ index.html и login.html корректно содержат структуру приложения');

// 6. Проверяем интеграцию динамического онлайн-поиска (по фонотеке и сети)
const tracksViewHtmlPath = path.join(frontendDir, 'themes', 'obsidian-glass', 'components', 'views', 'tracks.html');
const tracksViewHtml = fs.readFileSync(tracksViewHtmlPath, 'utf8');
assert.ok(tracksViewHtml.includes('id="searchTabsBar"') && tracksViewHtml.includes('data-ui="tracksView.searchTabsBar"'), 'tracks.html должен содержать searchTabsBar и data-ui="tracksView.searchTabsBar"');
assert.ok(tracksViewHtml.includes('id="searchCandidatesView"') && tracksViewHtml.includes('data-ui="tracksView.searchCandidatesView"'), 'tracks.html должен содержать searchCandidatesView и data-ui="tracksView.searchCandidatesView"');

const searchJsPath = path.join(frontendDir, 'js', 'ui', 'search.js');
const searchJs = fs.readFileSync(searchJsPath, 'utf8');
assert.ok(searchJs.includes('searchCandidates'), 'search.js должен запрашивать кандидатов из сети через searchCandidates');
assert.ok(searchJs.includes('downloadCandidate'), 'search.js должен поддерживать скачивание кандидатов через downloadCandidate');
assert.ok(searchJs.includes('toggleCandidatePreview'), 'search.js должен поддерживать предпрослушивание кандидатов');
console.log('✓ Архитектура динамического поиска по фонотеке и сети успешно верифицирована');

// 7. Проверяем интеграцию переименования плейлистов во фронтенде (Desktop & Server Web UI)
const apiJs = fs.readFileSync(path.join(frontendDir, 'js', 'api.js'), 'utf8');
assert.ok(apiJs.includes('export async function renamePlaylist'), 'api.js должен экспортировать renamePlaylist');
const playlistsViewHtmlPath = path.join(frontendDir, 'themes', 'obsidian-glass', 'components', 'views', 'playlists.html');
const playlistsViewHtml = fs.readFileSync(playlistsViewHtmlPath, 'utf8');
assert.ok(playlistsViewHtml.includes('id="btnRenamePlaylist"') && playlistsViewHtml.includes('data-ui="playlistsView.renameBtn"'), 'playlists.html должен содержать кнопку btnRenamePlaylist и data-ui="playlistsView.renameBtn"');
const playlistsJs = fs.readFileSync(path.join(frontendDir, 'js', 'ui', 'playlists.js'), 'utf8');
assert.ok(playlistsJs.includes('promptRenamePlaylist'), 'ui/playlists.js должен содержать promptRenamePlaylist');
console.log('✓ Интеграция переименования плейлистов во фронтенде верифицирована');

// 8. Проверяем целостность каталога тем themes/catalog.json и базовых CSS-токенов
const catalogPath = path.join(frontendDir, 'themes', 'catalog.json');
const catalog = JSON.parse(fs.readFileSync(catalogPath, 'utf8'));
assert.ok(Array.isArray(catalog.themes) && catalog.themes.length >= 4, 'catalog.json должен описывать доступные темы');
for (const themeId of catalog.themes) {
  const manifestPath = path.join(frontendDir, 'themes', themeId, 'theme.json');
  assert.ok(fs.existsSync(manifestPath), `Манифест темы ${themeId}/theme.json должен существовать`);
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
  assert.strictEqual(manifest.id, themeId, `id в ${themeId}/theme.json должен совпадать с папкой темы`);
}
const varsCss = fs.readFileSync(path.join(frontendDir, 'themes', 'obsidian-glass', 'css', 'variables.css'), 'utf8');
for (const token of ['--bg-main', '--bg-card', '--bg-elevated', '--bg-well', '--primary', '--accent-cyan', '--text-primary', '--text-secondary', '--border-subtle']) {
  assert.ok(varsCss.includes(token), `Базовые токены темы должны содержать CSS-переменную ${token}`);
}
console.log('✓ Каталог тем, манифесты и обязательные CSS-токены проверены');

console.log('--- ВСЕ АССЕТ-ТЕСТЫ УСПЕШНО ПРОЙДЕНЫ! ---');
