// actualizaciones/Actualizaciones.js
// Extraído automáticamente de index.html (FiscalSync) — Fase 2.
// No se modificó ninguna línea de lógica: es exactamente el código original,
// solo reordenado por módulo.



    // ══════════════════════════════════════════════════════════════════
    // AGREGADO NUEVO: ACTUALIZACIONES (auto-updater vía GitHub Releases)
    // ══════════════════════════════════════════════════════════════════

    function openUpdateModal() {
        var modal = document.getElementById('updateModal');
        modal.style.display = 'flex';
        modal.classList.remove('hidden');
        updateSetStatusIcon('idle');
        document.getElementById('updateVersionArrowWrap').style.display = 'none';
        var verEl = document.getElementById('updateCurrentVersion');
        verEl.textContent = '...';
        if (window.fiscalAPI && window.fiscalAPI.getAppVersion) {
            window.fiscalAPI.getAppVersion().then(function(v) {
                verEl.textContent = v || '—';
            }).catch(function() {
                verEl.textContent = '—';
            });
        } else {
            verEl.textContent = '—';
        }
    }

    function closeUpdateModal() {
        var modal = document.getElementById('updateModal');
        modal.style.display = 'none';
        modal.classList.add('hidden');
    }

    // Alterna cuál ícono de estado se muestra dentro del círculo (idle/checking/ok/download/error)
    function updateSetStatusIcon(kind) {
        var icons = { idle: 'updateStatusIconIdle', checking: 'updateStatusIconChecking', ok: 'updateStatusIconOk', download: 'updateStatusIconDownload', error: 'updateStatusIconError' };
        Object.keys(icons).forEach(function(k) {
            document.getElementById(icons[k]).style.display = (k === kind) ? 'block' : 'none';
        });
        var box = document.getElementById('updateStatusBox');
        var borderColors = { idle: 'var(--rp-border-strong)', checking: '#1f3a5f', ok: '#14532d', download: '#1f3a5f', error: '#4c1d1d' };
        box.style.borderColor = borderColors[kind] || 'var(--rp-border-strong)';
    }

    function checkForUpdatesUI() {
        if (!window.fiscalAPI || !window.fiscalAPI.checkForUpdates) {
            document.getElementById('updateStatusText').textContent = 'Esta función no está disponible en este entorno.';
            updateSetStatusIcon('error');
            return;
        }
        var btn = document.getElementById('updateActionBtn');
        btn.disabled = true;
        btn.style.opacity = '0.6';
        document.getElementById('updateVersionArrowWrap').style.display = 'none';
        document.getElementById('updateStatusText').textContent = 'Buscando actualizaciones...';
        document.getElementById('updateProgressWrap').style.display = 'none';
        updateSetStatusIcon('checking');
        window.fiscalAPI.checkForUpdates();
    }

    // Escucha los eventos que manda main.js durante todo el proceso
    if (window.fiscalAPI && window.fiscalAPI.onUpdateStatus) {
        window.fiscalAPI.onUpdateStatus(function(data) {
            var statusText = document.getElementById('updateStatusText');
            var progressWrap = document.getElementById('updateProgressWrap');
            var progressBar = document.getElementById('updateProgressBar');
            var progressLabel = document.getElementById('updateProgressLabel');
            var btn = document.getElementById('updateActionBtn');
            var dot = document.getElementById('updateDotBadge');
            var arrowWrap = document.getElementById('updateVersionArrowWrap');
            var targetVerEl = document.getElementById('updateTargetVersion');

            if (data.status === 'checking') {
                statusText.textContent = 'Buscando actualizaciones...';
                updateSetStatusIcon('checking');
            } else if (data.status === 'not-available') {
                statusText.textContent = 'Ya tienes la última versión instalada.';
                updateSetStatusIcon('ok');
                btn.disabled = false; btn.style.opacity = '1';
                btn.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.5" d="M21 21l-4.35-4.35M19 11a8 8 0 11-16 0 8 8 0 0116 0z"/></svg> Buscar actualizaciones';
                btn.setAttribute('onclick', 'checkForUpdatesUI()');
            } else if (data.status === 'available') {
                statusText.textContent = 'Versión ' + data.version + ' encontrada. Descargando...';
                updateSetStatusIcon('download');
                progressWrap.style.display = 'block';
                targetVerEl.textContent = data.version || '—';
                arrowWrap.style.display = 'flex';
            } else if (data.status === 'downloading') {
                updateSetStatusIcon('download');
                progressWrap.style.display = 'block';
                var pct = data.percent || 0;
                progressBar.style.width = pct + '%';
                progressLabel.textContent = pct + '%';
                statusText.textContent = 'Descargando actualización...';
            } else if (data.status === 'downloaded') {
                statusText.textContent = 'Actualización descargada. Instalando y reiniciando...';
                updateSetStatusIcon('ok');
                progressWrap.style.display = 'none';
                btn.disabled = true;
                btn.style.opacity = '0.6';
                btn.innerHTML = 'Reiniciando...';
                // No se necesita ninguna acción del usuario: main.js instala y reinicia sola en unos segundos.
            } else if (data.status === 'error') {
                statusText.textContent = 'Error al buscar actualizaciones: ' + (data.message || 'desconocido');
                updateSetStatusIcon('error');
                progressWrap.style.display = 'none';
                btn.disabled = false; btn.style.opacity = '1';
                btn.innerHTML = 'Reintentar';
                btn.setAttribute('onclick', 'checkForUpdatesUI()');
            }
        });
    }

    function installUpdateUI() {
        fsConfirm('La aplicación se cerrará y se reiniciará con la nueva versión. ¿Continuar?', function() {
            window.fiscalAPI.installUpdate();
        });
    }


    // ══════════════════════════════════════════════════════════════════
    // AGREGADO NUEVO: ACTUALIZACIONES AUTOMÁTICAS + NOVEDADES DE VERSIÓN
    // - El interruptor vive en Admin > Sistema (index.html). Su estado se
    //   guarda en main.js (update-config.json) porque main necesita leerlo
    //   al arrancar para disparar la revisión automática.
    // - La búsqueda/descarga/instalación reutiliza el flujo existente de
    //   main.js; aquí solo se maneja el interruptor y el modal de novedades.
    // ══════════════════════════════════════════════════════════════════

    function _autoUpdateSetSlide(on) {
        var el = document.getElementById('adminAutoUpdateToggle');
        if (!el) return;
        el.classList.toggle('on', !!on);
        el.setAttribute('aria-checked', on ? 'true' : 'false');
    }

    // Se llama desde switchAdminTab('sistema') en Admin.js
    function loadAutoUpdateUI() {
        _autoUpdateSetSlide(false);
        if (!window.fiscalAPI || !window.fiscalAPI.getUpdateConfig) return;
        window.fiscalAPI.getUpdateConfig().then(function(r) {
            if (r && r.ok && r.config) _autoUpdateSetSlide(r.config.autoUpdate === true);
        }).catch(function() {});
    }

    function toggleAutoUpdate() {
        if (!window.fiscalAPI || !window.fiscalAPI.setAutoUpdate) return;
        var el = document.getElementById('adminAutoUpdateToggle');
        var nuevo = !(el && el.classList.contains('on'));
        _autoUpdateSetSlide(nuevo); // respuesta inmediata
        window.fiscalAPI.setAutoUpdate(nuevo).then(function(r) {
            if (!r || !r.ok) {
                _autoUpdateSetSlide(!nuevo); // no se pudo guardar: revertir
                fsAlert('No se pudo guardar la preferencia de actualizaciones automáticas.');
            }
        }).catch(function() {
            _autoUpdateSetSlide(!nuevo);
            fsAlert('No se pudo guardar la preferencia de actualizaciones automáticas.');
        });
    }

    // Convierte las notas del release (HTML de GitHub) en DOM seguro: solo
    // etiquetas de texto básicas; sin scripts, imágenes, estilos ni enlaces
    // (un enlace dentro de la ventana de Electron podría navegar fuera de la app).
    function _novedadesSanitizar(html, destino) {
        var permitidas = { P:1, BR:1, UL:1, OL:1, LI:1, STRONG:1, B:1, EM:1, I:1, H1:1, H2:1, H3:1, H4:1, H5:1, H6:1, CODE:1, PRE:1, BLOCKQUOTE:1, HR:1 };
        var descartar = { SCRIPT:1, STYLE:1, IFRAME:1, OBJECT:1, EMBED:1, LINK:1, META:1, IMG:1, SVG:1, VIDEO:1, AUDIO:1, FORM:1, INPUT:1, BUTTON:1, TEXTAREA:1, SELECT:1 };
        var doc = new DOMParser().parseFromString(String(html || ''), 'text/html');
        function copiar(origen, padre) {
            Array.prototype.forEach.call(origen.childNodes, function(n) {
                if (n.nodeType === 3) { padre.appendChild(document.createTextNode(n.nodeValue)); return; }
                if (n.nodeType !== 1) return;
                var tag = n.tagName.toUpperCase();
                if (descartar[tag]) return;
                if (permitidas[tag]) {
                    var nuevo = document.createElement(tag.toLowerCase());
                    copiar(n, nuevo);
                    padre.appendChild(nuevo);
                } else {
                    copiar(n, padre); // etiqueta no permitida (ej. <a>, <div>): se conserva solo su texto
                }
            });
        }
        copiar(doc.body, destino);
    }

    function closeWhatsNewModal() {
        var modal = document.getElementById('whatsNewModal');
        if (!modal) return;
        modal.style.display = 'none';
        modal.classList.add('hidden');
    }

    // Al abrir la app: si se acaba de instalar una actualización, muestra
    // sus novedades UNA sola vez (se borra el pendiente al mostrarlas).
    function mostrarNovedadesPendientes() {
        if (!window.fiscalAPI || !window.fiscalAPI.getPendingWhatsNew) return;
        window.fiscalAPI.getPendingWhatsNew().then(function(r) {
            if (!r || !r.ok || !r.pending) return;
            var modal = document.getElementById('whatsNewModal');
            var body  = document.getElementById('whatsNewBody');
            var title = document.getElementById('whatsNewTitle');
            if (!modal || !body || !title) return;

            title.textContent = 'FiscalSync FE se actualizó a la versión ' + r.pending.version;
            body.textContent = '';
            _novedadesSanitizar(r.pending.notes, body);
            if (!body.textContent.trim()) {
                var p = document.createElement('p');
                p.textContent = 'Esta versión no incluye notas de cambios.';
                body.appendChild(p);
            }
            modal.style.display = 'flex';
            modal.classList.remove('hidden');

            // Se borra al mostrarlo para que salga una sola vez aunque la app se cierre.
            if (window.fiscalAPI.clearPendingWhatsNew) window.fiscalAPI.clearPendingWhatsNew().catch(function() {});
        }).catch(function() {});
    }

    setTimeout(mostrarNovedadesPendientes, 1500);
