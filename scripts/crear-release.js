// scripts/crear-release.js
// Crea (si no existe) el release BORRADOR de la versión actual en GitHub ANTES
// de que electron-builder suba los archivos.
//
// Por qué: electron-builder sube el .exe, el .blockmap y latest.yml en
// paralelo; si el release todavía no existe, cada subida intenta crearlo y
// aparecen dos borradores con el mismo número de versión. Con el release ya
// creado, todas las subidas lo encuentran y se agregan al mismo.
//
// Uso (desde package.json):  npm run release
// Requiere la variable de entorno GH_TOKEN (la misma que ya usas al publicar).
// Si existe un archivo RELEASE_NOTES.md en la raíz del proyecto, su contenido
// se usa como descripción del release (es lo que verá el usuario en el modal
// de "Novedades de la versión").

const fs = require('fs');
const path = require('path');
const pkg = require('../package.json');

function fallar(msg) {
  console.error('[crear-release] ' + msg);
  process.exit(1);
}

const pub = pkg.build && pkg.build.publish;
if (!pub || pub.provider !== 'github' || !pub.owner || !pub.repo) {
  fallar('No se encontró build.publish (provider github, owner, repo) en package.json.');
}

const token = process.env.GH_TOKEN || process.env.GITHUB_TOKEN;
if (!token) fallar('Falta la variable de entorno GH_TOKEN.');

const tag = 'v' + pkg.version;
const base = 'https://api.github.com/repos/' + pub.owner + '/' + pub.repo;

async function api(url, options, redirecciones) {
  redirecciones = redirecciones || 0;
  const res = await fetch(url, Object.assign({}, options, {
    redirect: 'manual',
    headers: {
      'Authorization': 'Bearer ' + token,
      'Accept': 'application/vnd.github+json',
      'User-Agent': 'fiscalsync-fe-release-script',
      'Content-Type': 'application/json'
    }
  }));
  // El repositorio fue renombrado/movido: GitHub responde con una redirección.
  if ([301, 302, 307, 308].indexOf(res.status) !== -1 && redirecciones < 3) {
    const destino = res.headers.get('location');
    if (destino) return api(destino, options, redirecciones + 1);
  }
  if (!res.ok) {
    let detalle = '';
    try { detalle = (await res.json()).message || ''; } catch (e) {}
    fallar('GitHub respondió ' + res.status + (detalle ? ': ' + detalle : ''));
  }
  return res.json();
}

(async function () {
  const releases = await api(base + '/releases?per_page=100', { method: 'GET' });
  const existente = releases.find(function (r) { return r.tag_name === tag; });
  if (existente) {
    console.log('[crear-release] Ya existe el release ' + tag + (existente.draft ? ' (borrador)' : '') + '. Se reutiliza.');
    return;
  }

  let notas = '';
  const archivoNotas = path.join(__dirname, '..', 'RELEASE_NOTES.md');
  if (fs.existsSync(archivoNotas)) notas = fs.readFileSync(archivoNotas, 'utf8');

  await api(base + '/releases', {
    method: 'POST',
    body: JSON.stringify({ tag_name: tag, name: pkg.version, body: notas, draft: true })
  });
  console.log('[crear-release] Release borrador ' + tag + ' creado' + (notas ? ' con las notas de RELEASE_NOTES.md.' : ' (sin notas).'));
})().catch(function (e) { fallar(e.message); });
