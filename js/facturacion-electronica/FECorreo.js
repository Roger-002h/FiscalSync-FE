// facturacion-electronica/FECorreo.js
// Extraído automáticamente de index.html (FiscalSync) — Fase 2.
// No se modificó ninguna línea de lógica: es exactamente el código original,
// solo reordenado por módulo.



    // ════════════════════════════════════════════════════════════════════
    // Integración 01 — Envío de Correos desde Facturación Electrónica
    // ────────────────────────────────────────────────────────────────────
    // Objetivo (Sección 2 del pedido): cuando el usuario genera un
    // documento en Facturación Electrónica, debe quedar automáticamente
    // preparado para enviarlo por correo — sin salir de Facturación
    // Electrónica, sin abrir el Módulo de Correos a mano, sin buscar el
    // documento, sin cargar el PDF a mano y sin volver a escribir el
    // correo del cliente.
    //
    // NO se reinventa el Módulo de Correos DTE: esta sección solo arma el
    // registro (usando exactamente la misma estructura {pdfPath, jsonPath,
    // numDoc, tipoCodigo, ...} que ya usa _correosExtraerDocumento) y
    // reutiliza _correosLoadDocs/_correosSaveDocs, _correosExtraerDocumento,
    // correosEnviarIndividual, correosActualizarCorreo y
    // _correosRegistrarEnHistorial (esta última ya la llama
    // correosEnviarIndividual por dentro). El envío real, la plantilla, el
    // SMTP y el historial son 100% del módulo existente (ver Sección 17).
    // ════════════════════════════════════════════════════════════════════

    // Empareja el .json y el .pdf de UN MISMO documento (main.js los
    // guarda con el mismo nombre base — ver Sección 14 del pedido y el
    // comentario "Punto 6" en main.js) antes de construir el registro de
    // correo, para no mostrar el modal de envío con el PDF todavía sin
    // llegar (Sección 14, "IMPORTANTE").
    //
    // Corrección 02 — el modal tardaba SIEMPRE ~10 segundos en abrir aun
    // cuando el .json y el .pdf ya estaban descargados en disco. Causa
    // raíz: cuando el navegador/Electron descarga un archivo y YA existe
    // otro con ese mismo nombre en la carpeta (por ejemplo, de una
    // generación anterior del mismo documento), le agrega automáticamente
    // un sufijo " (1)", " (2)", etc. Si ese sufijo solo lo recibe el
    // .json o solo el .pdf, sus nombres base dejaban de coincidir
    // EXACTAMENTE y el emparejamiento de abajo nunca se completaba.
    // _feCorreoBaseNameNormal le quita ese sufijo antes de comparar, para
    // que ambos archivos del mismo documento se sigan emparejando aunque
    // uno de los dos haya recibido el sufijo de duplicado.
    //
    // Corrección 03 — ANTES, si faltaba uno de los dos archivos, el
    // sistema esperaba un tiempo FIJO (1200 ms, y antes de eso 10000 ms)
    // y luego abría igual "Documento listo para enviar" con solo el JSON,
    // aunque el PDF todavía no hubiera llegado. Eso ya no pasa: ahora NO
    // hay ningún timeout que dispare la apertura del modal por sí solo;
    // "Documento listo para enviar" solo se abre cuando _feCorreoOnDescarga
    // confirma que entry.jsonPath Y entry.pdfPath EXISTEN los dos.
    //
    // Corrección 03 (2da vuelta) — el modal "Procesando documento…" ya
    // NO aparece de inmediato apenas se detecta el .json. Ahora, al
    // detectar el primer archivo del par (.json o .pdf), el sistema
    // arranca una espera de FE_CORREO_PRE_DELAY_MS (~5s) en segundo
    // plano, SIN mostrar todavía ningún modal, para darle tiempo al otro
    // archivo (típicamente el .pdf) de terminar de descargarse. Recién
    // cuando esa espera termina se muestra "Procesando documento…" y se
    // comprueba si los archivos ya están disponibles; si falta alguno,
    // el modal se queda visible esperando el evento real de descarga que
    // falte (sin ningún avance automático por tiempo). El único timer
    // que puede cerrar el modal por sí mismo es _feCorreoStaleTimeout,
    // que no abre nada — es solo una salvaguarda para no dejar la
    // pantalla de carga esperando para siempre si algo sale mal (por
    // ejemplo Hacienda nunca llega a abrir la pestaña del PDF): en ese
    // caso muy excepcional, se oculta la pantalla de carga y se avisa
    // con un mensaje de error, nunca se avanza a "listo para enviar" sin
    // los dos archivos confirmados.
    //
    // El botón "X" del modal (_feCorreoCancelarProcesando) permite al
    // usuario cancelar manualmente esta espera/emparejamiento en
    // cualquier momento: cierra el modal, cancela el armado automático
    // de "Documento listo para enviar" para los documentos que estaban
    // pendientes, y marca sus baseName en _feCorreoCanceladas para que
    // los archivos que terminen de llegar después ya no reabran el
    // modal ni el flujo automático — pero SIN borrar del disco ningún
    // archivo .json/.pdf que ya se haya descargado.
    var _feCorreoPendParEspera = {}; // baseName -> { jsonPath, pdfPath, delayTimer, staleTimer, modalVisible }
    var _feCorreoCanceladas    = {}; // solo limpia/avisa; nunca abre el modal

    function _feCorreoBaseNameNormal(fileName) {
        return fileName.replace(/\.(json|pdf)$/i, '').replace(/\s*\(\d+\)$/, '');
    }

    function _feCorreoOnDescarga(info) {
        if (!info || !info.ok) return;
        if (info.ext !== '.json' && info.ext !== '.pdf') return;
        if (!info.path) return;

        var sep      = info.path.indexOf('\\') > -1 ? '\\' : '/';
        var fileName = info.path.substring(info.path.lastIndexOf(sep) + 1);
        var baseName = _feCorreoBaseNameNormal(fileName);

        // El usuario canceló manualmente el procesamiento de este
        // documento con la "X": se ignora el emparejamiento automático
        // de ahora en más (los archivos ya quedaron guardados en disco,
        // pero no se reabre "Procesando documento…" ni "Documento listo
        // para enviar" para él).
        if (_feCorreoCanceladas[baseName]) return;

        var entry = _feCorreoPendParEspera[baseName];
        if (!entry) { entry = { jsonPath: '', pdfPath: '', delayTimer: null, staleTimer: null, modalVisible: false }; _feCorreoPendParEspera[baseName] = entry; }
        if (info.ext === '.json') entry.jsonPath = info.path;
        if (info.ext === '.pdf')  entry.pdfPath  = info.path;
        if (entry.staleTimer) { clearTimeout(entry.staleTimer); entry.staleTimer = null; }

        if (entry.jsonPath && entry.pdfPath) {
            // Confirmación REAL de que los dos archivos existen. Si el
            // modal "Procesando documento…" todavía no llegó a
            // mostrarse (seguimos dentro de los ~5s de espera en
            // segundo plano), no hace falta mostrarlo: se cancela esa
            // espera y se procede directo. Si ya estaba visible, se
            // cierra al procesar el documento.
            if (entry.delayTimer) { clearTimeout(entry.delayTimer); entry.delayTimer = null; }
            delete _feCorreoPendParEspera[baseName];
            _feCorreoProcesarDocumentoListo(entry.jsonPath, entry.pdfPath);
            return;
        }

        // Todavía falta uno de los dos archivos. Si el modal ya está
        // visible (ya pasaron los ~5s de espera para este documento),
        // simplemente se mantiene mostrado y se sigue esperando el
        // evento real del archivo que falte. Si todavía no se cumplió
        // la espera inicial, no se hace nada más aquí — el propio
        // delayTimer, al cumplirse, se encarga de mostrar el modal y
        // comprobar el estado de los archivos en ese momento.
        if (entry.modalVisible) {
            _feCorreoMostrarProcesando();
            _feCorreoArmarStaleTimer(baseName);
        } else if (!entry.delayTimer) {
            entry.delayTimer = setTimeout(function() {
                _feCorreoTrasEsperaInicial(baseName);
            }, FE_CORREO_PRE_DELAY_MS);
        }
    }

    // Se ejecuta una única vez por documento, transcurridos los ~5s de
    // espera en segundo plano (Corrección 03, 2da vuelta, punto 2/3).
    // Recién aquí se muestra "Procesando documento…" y se comprueba si
    // los archivos necesarios (.json/.pdf) ya están disponibles.
    function _feCorreoTrasEsperaInicial(baseName) {
        var entry = _feCorreoPendParEspera[baseName];
        if (!entry) return; // ya se completó o se canceló mientras tanto
        entry.delayTimer = null;

        if (entry.jsonPath && entry.pdfPath) {
            // Ambos archivos ya llegaron durante la espera inicial: se
            // procede directo, sin necesidad de mostrar el modal.
            delete _feCorreoPendParEspera[baseName];
            _feCorreoProcesarDocumentoListo(entry.jsonPath, entry.pdfPath);
            return;
        }

        // Todavía falta alguno: ahora sí se muestra "Procesando
        // documento…" y se arma la salvaguarda de tiempo máximo.
        entry.modalVisible = true;
        _feCorreoMostrarProcesando();
        _feCorreoArmarStaleTimer(baseName);
    }

    function _feCorreoArmarStaleTimer(baseName) {
        var entry = _feCorreoPendParEspera[baseName];
        if (!entry) return;
        if (entry.staleTimer) return; // ya armado
        entry.staleTimer = setTimeout(function() {
            var pend = _feCorreoPendParEspera[baseName];
            if (!pend) return; // ya se completó el par mientras tanto
            delete _feCorreoPendParEspera[baseName];
            // No hay más documentos pendientes de emparejar: recién ahí
            // se oculta la pantalla de carga (si quedara otro documento
            // en proceso, se mantiene visible por ese otro).
            if (!_feCorreoHayModalesPendientesVisibles()) {
                _feCorreoOcultarProcesando();
            }
            showToast('No se pudo confirmar la descarga completa del documento (.json/.pdf). Vuelve a generarlo desde Hacienda si hace falta.', 'error');
        }, FE_CORREO_STALE_MS);
    }

    function _feCorreoHayModalesPendientesVisibles() {
        for (var k in _feCorreoPendParEspera) {
            if (_feCorreoPendParEspera[k].modalVisible) return true;
        }
        return false;
    }

    // Corrección 03 — Pantalla de carga "Procesando documento…": se
    // muestra recién después de los ~5s de espera en segundo plano
    // (_feCorreoTrasEsperaInicial) y mientras _feCorreoOnDescarga
    // todavía está esperando alguno de los dos archivos (.json/.pdf); se
    // cierra automáticamente en cuanto _feCorreoProcesarDocumentoListo
    // confirma el documento y abre "Documento listo para enviar", o si
    // el usuario la cancela manualmente con la "X".
    function _feCorreoMostrarProcesando() {
        var modal = document.getElementById('feCorreoProcesandoModal');
        if (!modal) return;
        if (modal.classList.contains('modal-open')) return; // ya visible
        modal.style.display = 'flex';
        modal.classList.add('modal-open');
        lucide.createIcons();
    }

    function _feCorreoOcultarProcesando() {
        var modal = document.getElementById('feCorreoProcesandoModal');
        if (!modal) return;
        if (modal.style.display === 'none') return; // ya oculto
        _cerrarModalAnimado('feCorreoProcesandoModal');
    }

    // Botón "X" del modal "Procesando documento…" (Corrección 03, 2da
    // vuelta, punto 5). Cancela manualmente la espera/emparejamiento
    // automático de TODOS los documentos actualmente pendientes: cierra
    // el modal, no abre después "Documento listo para enviar" para
    // ninguno de ellos, y NO borra del disco ningún archivo .json/.pdf
    // que ya se haya descargado — solo deja de esperarlos.
    function _feCorreoCancelarProcesando() {
        Object.keys(_feCorreoPendParEspera).forEach(function(baseName) {
            var entry = _feCorreoPendParEspera[baseName];
            if (entry.delayTimer) clearTimeout(entry.delayTimer);
            if (entry.staleTimer) clearTimeout(entry.staleTimer);
            _feCorreoCanceladas[baseName] = true;
        });
        _feCorreoPendParEspera = {};
        _feCorreoOcultarProcesando();
    }

    // Lee el JSON recién descargado (vía IPC, igual que
    // _correosProcessarArchivosElectron ya hace para la carga manual),
    // arma el documento con _correosExtraerDocumento (MISMA lógica que ya
    // extrae receptor/correo/monto/etc. para el Módulo de Correos DTE) y
    // lo agrega a la cola de correos evitando duplicados (Sección 13:
    // identificador principal = numDoc, ya sea número de control o código
    // de generación, según lo que _correosExtraerDocumento haya resuelto).
    //
    // Solo se llama cuando _feCorreoOnDescarga ya confirmó que el .json Y
    // el .pdf existen los dos — por eso, apenas entra aquí, ya se puede
    // cerrar la pantalla de "Procesando documento…".
    // CAMBIO — antes, varias salidas de esta función eran silenciosas (JSON
    // ilegible, sin número de documento, documento ya registrado, error al
    // armar el modal) y el modal simplemente no aparecía, sin ninguna pista.
    // Ahora cada salida deja un aviso y un mensaje en consola con prefijo
    // "[FE Correo]", y la lectura del JSON se reintenta una vez (el archivo
    // puede estar aún escribiéndose en disco justo al terminar la descarga).
    function _feCorreoProcesarDocumentoListo(jsonPath, pdfPath, _reintento) {
        _feCorreoOcultarProcesando();

        var sep        = jsonPath.indexOf('\\') > -1 ? '\\' : '/';
        var fileName   = jsonPath.substring(jsonPath.lastIndexOf(sep) + 1);
        var folderPath = jsonPath.substring(0, jsonPath.lastIndexOf(sep));

        var readPromise = null;
        if (window.fiscalAPI && window.fiscalAPI.readJson) {
            readPromise = window.fiscalAPI.readJson(folderPath, fileName);
        } else if (window.electronAPI && window.electronAPI.readJson) {
            readPromise = window.electronAPI.readJson(folderPath, fileName);
        }
        if (!readPromise) return;

        readPromise.then(function(json) {
            if (!json || json.error) {
                console.warn('[FE Correo] No se pudo leer el JSON:', jsonPath, json && json.error);
                if (!_reintento) {
                    setTimeout(function() { _feCorreoProcesarDocumentoListo(jsonPath, pdfPath, true); }, 1000);
                } else {
                    showToast('No se pudo leer el JSON descargado, por eso no se abrió el modal de envío.', 'error');
                }
                return;
            }

            // Proyecto FiscalSync FE — se quitó la llamada a
            // _feVentasAutoRegistrar(): clasificaba y agregaba el
            // documento al Libro de Ventas de Gestión (Libros IVA), que no
            // forma parte de este proyecto. La preparación del documento
            // para Correo (abajo) sigue funcionando exactamente igual.

            var doc = _correosExtraerDocumento(json, fileName);
            if (!doc || !doc.numDoc) {
                console.warn('[FE Correo] El JSON no tiene número de documento:', jsonPath);
                showToast('No se pudo identificar el documento en el JSON, por eso no se abrió el modal de envío.', 'error');
                return;
            }

            doc.jsonPath = jsonPath;
            doc.pdfPath  = pdfPath || '';

            var docs = _correosLoadDocs();
            var existente = docs.find(function(d) { return d.numDoc === doc.numDoc; });

            if (existente) {
                // Sección 13 — ya existe un registro para este documento
                // (por ejemplo, si Hacienda disparó 'will-download' dos
                // veces para el mismo archivo): no se duplica, solo se
                // completan los adjuntos si faltaban.
                var cambio = false;
                if (!existente.jsonPath && doc.jsonPath) { existente.jsonPath = doc.jsonPath; cambio = true; }
                if (!existente.pdfPath  && doc.pdfPath)  { existente.pdfPath  = doc.pdfPath;  cambio = true; }
                if (!existente.codigoGeneracion && doc.codigoGeneracion) { existente.codigoGeneracion = doc.codigoGeneracion; cambio = true; }
                if (cambio) { _correosSaveDocs(docs); _feCorreoActualizarStats(); _feCorreoRefreshActiveTab(); }
                console.log('[FE Correo] Documento ya registrado, no se abre el modal:', doc.numDoc);
                showToast('Este documento ya estaba en la lista de Correo, por eso no se abrió el modal de envío.', 'info');
                return;
            }

            docs.push(doc);
            _correosSaveDocs(docs);
            _feCorreoActualizarStats();
            _feCorreoRefreshActiveTab();

            // Sección 5 — el documento ya está realmente disponible (los
            // dos archivos confirmados): recién aquí se abre "Documento
            // listo para enviar" — pero SOLO si la empresa activa tiene
            // el módulo de correo configurado (emp.correosActivo, ver
            // Empresas.js). Si no lo tiene, el documento queda igual
            // registrado en la lista de Correos (arriba), pero no se
            // interrumpe al usuario con el modal.
            // AGREGADO NUEVO — Multiempresa: activeEmpresaId nunca se asigna
            // (era de Gestión); _correosGetEmpresaActiva() resuelve la empresa
            // de Facturación Electrónica activa.
            // CAMBIO — Envío por WhatsApp: el modal se abre también cuando
            // la empresa NO tiene correo configurado, porque ahora ofrece
            // una segunda vía de envío (WhatsApp). En ese caso el bloque de
            // correo queda deshabilitado (ver _feWaPrepararModal); con correo
            // configurado el comportamiento es el mismo de siempre.
            var _empActivaFE = _correosGetEmpresaActiva();
            if (_empActivaFE) {
                _feCorreoAbrirModalListoParaEnviar(docs.length - 1);
            } else {
                console.warn('[FE Correo] No se pudo resolver la empresa activa; no se abre el modal de envío.');
            }
        }).catch(function(err) {
            // No se pudo leer/procesar el JSON ya descargado — no dejar
            // la pantalla de carga esperando para siempre.
            _feCorreoOcultarProcesando();
            console.error('[FE Correo] Error al procesar el documento descargado:', err);
            showToast('Ocurrió un error al preparar el documento para el envío.', 'error', {
                title: 'Documento listo para enviar',
                details: (err && err.message) || ''
            });
        });
    }

    // Muestra el botón "Correo" de la barra superior solo si la empresa
    // activa tiene el correo configurado (mismo criterio que usa
    // _feCorreoProcesarDocumentoListo: emp.correosActivo). Si se
    // desconfigura con el panel abierto, lo cierra.
    function _feCorreoActualizarVisibilidad(emp) {
        var btn = document.getElementById('btnFeCorreo');
        if (!btn) return;
        // CAMBIO — «Envíos» ahora ofrece también WhatsApp, que no depende del
        // correo configurado: el botón se muestra siempre que haya empresa activa.
        var disponible = !!emp;
        btn.style.display = disponible ? 'flex' : 'none';
        if (!disponible) _feCorreoCerrarDropdown();
    }
    window._feCorreoActualizarVisibilidad = _feCorreoActualizarVisibilidad;

    // ── Panel flotante "Correo" (#feCorreoDropdown) ─────────────────────
    function _feCorreoToggleDropdown(ev) {
        if (ev) ev.stopPropagation();
        var dd = document.getElementById('feCorreoDropdown');
        if (!dd) return;
        if (dd.classList.contains('open')) {
            _feCorreoCerrarDropdown();
        } else {
            _feCorreoAbrirDropdown();
        }
    }

    function _feCorreoAbrirDropdown() {
        var dd = document.getElementById('feCorreoDropdown');
        if (!dd) return;
        dd.classList.add('open');
        _feCorreoShowTab('docs');
        _feCorreoActualizarStats();
        _feCorreoActualizarPosicion(); // AGREGADO (Cambio 03, Caso 2)
        _feConfigActualizarPosicion(); // AGREGADO (Cambio 03)
    }

    function _feCorreoCerrarDropdown() {
        var dd = document.getElementById('feCorreoDropdown');
        if (dd) dd.classList.remove('open');
        _feConfigActualizarPosicion(); // AGREGADO (Cambio 03)
    }

    // Cierra el panel al hacer clic fuera de él (mismo criterio que ya
    // usa #feClientesDropdown, sin tocar ese listener existente).
    document.addEventListener('click', function(e) {
        var dd  = document.getElementById('feCorreoDropdown');
        var btn = document.getElementById('btnFeCorreo');
        if (!dd || !dd.classList.contains('open')) return;
        if (dd.contains(e.target) || (btn && btn.contains(e.target))) return;
        // Clientes pertenece al mismo grupo: clicar en él no cierra Correo.
        var cli = document.getElementById('feClientesDropdown');
        var cliBtn = document.getElementById('btnFeClientes');
        if ((cli && cli.contains(e.target)) || (cliBtn && cliBtn.contains(e.target))) return;
        _feCorreoCerrarDropdown();
    });

    // Sección 10/20 — estadísticas del apartado Correo (Documentos,
    // Enviados, Pendientes, Errores) y el badge numérico del botón
    // "Correo" de la barra superior, ambos leídos directo de
    // _correosLoadDocs() (mismo almacenamiento que el módulo completo).
    function _feCorreoActualizarStats() {
        var docs = _correosLoadDocs();
        var pend = docs.filter(function(d) { return d.estado === 'pendiente' || !d.estado; }).length;
        var env  = docs.filter(function(d) { return d.estado === 'enviado'; }).length;
        var err  = docs.filter(function(d) { return d.estado === 'error'; }).length;

        var elT  = document.getElementById('feCorreoStatTotal');
        var elE  = document.getElementById('feCorreoStatEnviados');
        var elP  = document.getElementById('feCorreoStatPendientes');
        var elEr = document.getElementById('feCorreoStatErrores');
        if (elT)  elT.textContent  = docs.length;
        if (elE)  elE.textContent  = env;
        if (elP)  elP.textContent  = pend;
        if (elEr) elEr.textContent = err;

        var badge = document.getElementById('feCorreoBadgePendientes');
        if (badge) {
            if (pend > 0) { badge.style.display = 'inline-flex'; badge.textContent = pend > 99 ? '99+' : String(pend); }
            else { badge.style.display = 'none'; }
        }
    }

    // ═══════════════════════════════════════════════════════════════════
    // AGREGADO NUEVO — Agregado 02: búsqueda de documentos en el apartado
    // Correo. Filtra SOLO lo que se muestra en la pestaña Documentos; no
    // modifica los documentos guardados ni el envío masivo
    // (_feCorreoEnviarTodosPendientes sigue leyendo todos los documentos).
    // Busca únicamente en datos que el documento ya tiene guardados:
    // nombre del cliente, número de control (numDoc), código de generación
    // y tipo de documento (nombre y código). Ignora mayúsculas y tildes, y
    // todas las palabras escritas deben aparecer (en cualquiera de esos
    // campos). El envío individual es el botón "Enviar" que ya trae cada
    // fila (correosEnviarIndividual con el índice real del documento).
    // ═══════════════════════════════════════════════════════════════════
    var _feCorreoFiltroTexto = '';

    function _feCorreoNormalizarBusqueda(t) {
        var s = String(t == null ? '' : t).toLowerCase();
        try { s = s.normalize('NFD').replace(/[\u0300-\u036f]/g, ''); } catch (e) {}
        return s;
    }

    function _feCorreoCoincideBusqueda(doc, consulta) {
        var palabras = _feCorreoNormalizarBusqueda(consulta).split(/\s+/).filter(function(p) { return p; });
        if (!palabras.length) return true;
        var texto = _feCorreoNormalizarBusqueda([
            doc.nombreCliente, doc.numDoc, doc.codigoGeneracion, doc.tipo, doc.tipoCodigo
        ].join(' '));
        return palabras.every(function(p) { return texto.indexOf(p) !== -1; });
    }

    function _feCorreoBuscarCambio(valor) {
        _feCorreoFiltroTexto = String(valor || '');
        var btnLimpiar = document.getElementById('feCorreoBuscarLimpiar');
        if (btnLimpiar) btnLimpiar.style.display = _feCorreoFiltroTexto ? 'block' : 'none';
        _feCorreoRenderLista();
    }

    function _feCorreoBuscarLimpiar() {
        var inp = document.getElementById('feCorreoBuscar');
        if (inp) { inp.value = ''; inp.focus(); }
        _feCorreoBuscarCambio('');
    }

    // Sección 8 — lista simplificada de documentos pendientes/recientes.
    // Muestra como mínimo Cliente/Documento/Tipo/Fecha/Correo/Estado —
    // reutilizando las MISMAS clases visuales (.correos-estado-badge,
    // .correos-empty) que ya usa la tabla completa del Módulo de Correos.
    function _feCorreoRenderLista() {
        var cont = document.getElementById('feCorreoLista');
        if (!cont) return;
        var docs = _correosLoadDocs();

        if (docs.length === 0) {
            cont.innerHTML = '<div class="correos-empty"><div class="empty-icon-wrap"><i data-lucide="inbox" style="width:20px;height:20px;color:var(--rp-indigo);"></i></div>' +
                '<p style="font-size:13px;font-weight:500;color:var(--rp-text-secondary);">Sin documentos por enviar</p>' +
                '<p style="font-size:11px;color:var(--rp-text-secondary);">Los documentos que generes en Facturación Electrónica aparecerán aquí automáticamente</p></div>';
            lucide.createIcons();
            return;
        }

        // Más recientes primero, conservando el índice real (el mismo que
        // usa el arreglo en disco) para que Enviar/editar correo apunten
        // al documento correcto.
        var conIdx = docs.map(function(d, i) { return { doc: d, realIdx: i }; }).reverse();

        // AGREGADO NUEVO — Agregado 02: filtro de búsqueda (conserva el índice real).
        var consultaBusq = _feCorreoFiltroTexto.trim();
        var infoBusq = document.getElementById('feCorreoBuscarInfo');
        if (consultaBusq) {
            conIdx = conIdx.filter(function(item) { return _feCorreoCoincideBusqueda(item.doc, consultaBusq); });
            if (infoBusq) infoBusq.textContent = conIdx.length + ' de ' + docs.length + ' documento(s)';
            if (conIdx.length === 0) {
                cont.innerHTML = '<div class="correos-empty"><p style="font-size:13px;font-weight:500;color:var(--rp-text-secondary);">Sin resultados</p>' +
                    '<p style="font-size:11px;color:var(--rp-text-secondary);">Ningún documento coincide con la búsqueda.</p></div>';
                return;
            }
        } else if (infoBusq) {
            infoBusq.textContent = '';
        }

        cont.innerHTML = conIdx.map(function(item) {
            var doc = item.doc, realIdx = item.realIdx;
            var badgeCls = doc.estado === 'enviado' ? 'enviado' : (doc.estado === 'error' ? 'error' : 'pendiente');
            var badgeTxt = doc.estado === 'enviado' ? '✓ Enviado' : (doc.estado === 'error' ? '✗ Error' : (doc.estado === 'enviando' ? '↻ Enviando…' : '⏳ Pendiente'));
            // Agregado 02: el envío individual también está disponible en documentos ya enviados ("Reenviar", con confirmación).
            var puedeEnviar = doc.estado !== 'enviando';
            var yaEnviado = doc.estado === 'enviado';

            return '<div class="fe-cor-item">' +
                '<div class="fe-cor-item-top">' +
                    '<div style="min-width:0;">' +
                        '<div style="font-size:12.5px;font-weight:600;color:var(--rp-text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:230px;" title="' + doc.nombreCliente + '">' + doc.nombreCliente + '</div>' +
                        '<div style="font-size:10px;color:var(--rp-text-secondary);font-family:monospace;margin-top:2px;">' + doc.numDoc + '</div>' +
                        '<div style="font-size:10px;color:var(--rp-text-secondary);margin-top:2px;">' + doc.tipo + (doc.fecha ? ' · ' + doc.fecha : '') + '</div>' +
                    '</div>' +
                    '<span class="correos-estado-badge ' + badgeCls + '" style="white-space:nowrap;flex-shrink:0;">' + badgeTxt + '</span>' +
                '</div>' +
                '<input type="email" id="feCorreoInp_' + realIdx + '" value="' + (doc.correoCliente || '') + '" placeholder="Correo del destinatario…" onblur="_feCorreoActualizarCorreoLista(' + realIdx + ',this.value)">' +
                '<div class="fe-cor-item-actions">' +
                    (puedeEnviar
                        ? '<button onclick="_feCorreoEnviarDesdeLista(' + realIdx + ')" class="correos-action-btn primary" style="flex:1;padding:6px 8px;font-size:11px;justify-content:center;text-align:center;">' + (yaEnviado ? 'Reenviar correo' : 'Enviar correo') + '</button>'
                        : '') +
                    '<button onclick="_feWaDesdeLista(' + realIdx + ')" title="Enviar por WhatsApp Web" class="correos-action-btn secondary" style="flex:1;padding:6px 8px;font-size:11px;justify-content:center;text-align:center;border-color:var(--rp-success);color:var(--rp-success);">WhatsApp</button>' +
                    '<button onclick="correosEliminarDoc(' + realIdx + ')" title="Quitar de la lista" class="correos-action-btn secondary" style="flex:1;padding:6px 8px;font-size:11px;justify-content:center;text-align:center;">Quitar</button>' +
                '</div>' +
            '</div>';
        }).join('');
        lucide.createIcons();
    }

    // Cambiar el correo manualmente desde la lista simplificada — reutiliza
    // exactamente correosActualizarCorreo() (Sección 7: el cambio aplica
    // solo al envío de este documento, sin tocar el catálogo de clientes).
    function _feCorreoActualizarCorreoLista(idx, nuevoCorreo) {
        correosActualizarCorreo(idx, nuevoCorreo);
    }

    // Enviar desde la lista simplificada — reutiliza tal cual
    // correosEnviarIndividual() (SMTP, plantilla e historial 100%
    // existentes, ver Sección 6/9/17 del pedido).
    function _feCorreoEnviarDesdeLista(idx) {
        // Agregado 02: se toma el correo tal como está escrito en la fila (aunque
        // aún no se haya salido del campo), se guarda y se valida antes de enviar.
        var inp = document.getElementById('feCorreoInp_' + idx);
        if (inp) correosActualizarCorreo(idx, inp.value);
        var doc = _correosLoadDocs()[idx];
        if (!doc) { showToast('No se encontró el documento en la lista.', 'error'); return; }
        if (!doc.correoCliente) {
            showToast('Escribe el correo del destinatario en la fila de este documento y vuelve a presionar el botón.', 'error');
            if (inp) inp.focus();
            return;
        }
        if (!/^[^\s@,;<>"']+@[^\s@,;<>"']+\.[^\s@,;<>"']+$/.test(doc.correoCliente)) {
            showToast('El correo del destinatario no es válido: ' + doc.correoCliente, 'error');
            if (inp) inp.focus();
            return;
        }
        // Agregado 02: si ya fue enviado, se confirma antes de volver a enviarlo.
        if (doc && doc.estado === 'enviado') {
            fsConfirm('¿Reenviar documento?\nEste documento ya fue enviado a ' + (doc.correoCliente || 'su destinatario') + '. ¿Deseas enviarlo de nuevo?', function() {
                correosEnviarIndividual(idx);
            });
            return;
        }
        correosEnviarIndividual(idx);
    }

    // ── Pestañas del panel simplificado: Documentos / Historial reciente
    // (Sección 10) — el historial se LEE de _correosLoadHist(), el mismo
    // que ya usa correosRenderHistorial() en el módulo completo; aquí solo
    // se muestran las últimas entradas en un formato compacto, sin
    // duplicar el almacenamiento ni el historial completo.
    var _feCorreoActiveTab = 'docs';

    function _feCorreoShowTab(tab) {
        _feCorreoActiveTab = tab;
        var btnDocs = document.getElementById('feCorreoTabDocsBtn');
        var btnHist = document.getElementById('feCorreoTabHistBtn');
        if (btnDocs) { btnDocs.style.background = tab === 'docs' ? 'var(--rp-indigo)' : ''; btnDocs.style.color = tab === 'docs' ? '#fff' : ''; btnDocs.style.borderColor = tab === 'docs' ? 'transparent' : ''; }
        if (btnHist) { btnHist.style.background = tab === 'hist' ? 'var(--rp-indigo)' : ''; btnHist.style.color = tab === 'hist' ? '#fff' : ''; btnHist.style.borderColor = tab === 'hist' ? 'transparent' : ''; }
        // AGREGADO NUEVO — Agregado 02: la búsqueda solo aplica a la pestaña Documentos.
        var busqWrap = document.getElementById('feCorreoBuscarWrap');
        if (busqWrap) busqWrap.style.display = tab === 'hist' ? 'none' : '';
        // Botones de acción según la pestaña: Documentos → Enviar pendientes
        // (+ Sincronizar); Historial reciente → Borrar historial (+ Sincronizar).
        var btnEnviar  = document.getElementById('feCorreoEnviarBtn');
        var btnLimpiar = document.getElementById('feCorreoLimpiarBtn');
        if (btnEnviar)  btnEnviar.style.display  = tab === 'hist' ? 'none' : '';
        if (btnLimpiar) btnLimpiar.style.display = tab === 'hist' ? '' : 'none';
        if (tab === 'hist') _feCorreoRenderHistBreve();
        else _feCorreoRenderLista();
    }

    // Refresca lo que esté visible ahora mismo en el panel (Documentos o
    // Historial reciente) sin forzar un cambio de pestaña — usado por los
    // hooks de sincronización (envío, borrado, nuevo documento detectado).
    function _feCorreoRefreshActiveTab() {
        if (_feCorreoActiveTab === 'hist') _feCorreoRenderHistBreve();
        else _feCorreoRenderLista();
    }

    function _feCorreoRenderHistBreve() {
        var cont = document.getElementById('feCorreoLista');
        if (!cont) return;
        var hist = _correosLoadHist();
        if (hist.length === 0) {
            cont.innerHTML = '<div class="correos-empty"><div class="empty-icon-wrap"><i data-lucide="clock" style="width:20px;height:20px;color:var(--rp-indigo);"></i></div>' +
                '<p style="font-size:13px;font-weight:500;color:var(--rp-text-secondary);">Sin envíos registrados</p></div>';
            lucide.createIcons();
            return;
        }
        var recientes = hist.slice().reverse().slice(0, 15);
        cont.innerHTML = recientes.map(function(h) {
            return '<div class="fe-cor-item">' +
                '<div class="fe-cor-item-top">' +
                    '<div style="min-width:0;">' +
                        '<div style="font-size:12.5px;font-weight:600;color:var(--rp-text-primary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:230px;">' + h.cliente + '</div>' +
                        '<div style="font-size:10px;color:var(--rp-text-secondary);font-family:monospace;margin-top:2px;">' + h.documento + '</div>' +
                        '<div style="font-size:10px;color:var(--rp-text-secondary);margin-top:2px;">' + h.correo + ' · ' + h.fecha + '</div>' +
                    '</div>' +
                    '<span class="correos-estado-badge ' + (h.ok ? 'enviado' : 'error') + '" style="white-space:nowrap;flex-shrink:0;">' + (h.ok ? '✓ Enviado' : '✗ Error') + '</span>' +
                '</div>' +
                (h.error && !h.ok ? '<div style="font-size:9px;color:var(--rp-error);margin-top:6px;">' + h.error + '</div>' : '') +
            '</div>';
        }).join('');
        lucide.createIcons();
    }

    // ── Modal "Documento listo para enviar" (Sección 5) ─────────────────
    function _feCorreoAbrirModalListoParaEnviar(idx) {
        var docs = _correosLoadDocs();
        var doc  = docs[idx];
        if (!doc) return;

        document.getElementById('feCorreoListoIndex').value = idx;
        document.getElementById('feCorreoListoCliente').textContent = doc.nombreCliente || '—';
        document.getElementById('feCorreoListoTipo').textContent    = doc.tipo || '—';
        document.getElementById('feCorreoListoNumero').textContent  = doc.numDoc || '—';
        document.getElementById('feCorreoListoCorreo').value        = doc.correoCliente || '';

        var partesAdj = [];
        if (doc.pdfPath)  partesAdj.push('PDF');
        if (doc.jsonPath) partesAdj.push('JSON');
        document.getElementById('feCorreoListoAdjunto').textContent = partesAdj.length ? partesAdj.join(' + ') : 'Sin adjuntos';

        // AGREGADO — Envío por WhatsApp: llena el bloque de teléfono y
        // deja el modal en su vista principal (ver más abajo, _feWa…).
        _feWaPrepararModal(doc);

        var modal = document.getElementById('feCorreoListoModal');
        modal.style.display = 'flex';
        modal.classList.add('modal-open');
        lucide.createIcons();
    }

    function _feCorreoListoCerrar() {
        _cerrarModalAnimado('feCorreoListoModal');
    }

    // Guarda el correo (si el usuario lo corrigió) usando la misma función
    // que ya usa el resto del módulo — sin tocar el catálogo de clientes
    // (Sección 7).
    function _feCorreoListoGuardarCorreoEditado() {
        var idx = parseInt(document.getElementById('feCorreoListoIndex').value, 10);
        if (isNaN(idx) || idx < 0) return idx;
        var nuevoCorreo = document.getElementById('feCorreoListoCorreo').value;
        correosActualizarCorreo(idx, nuevoCorreo);
        return idx;
    }

    function _feCorreoListoEnviarAhora() {
        var idx = _feCorreoListoGuardarCorreoEditado();
        _feCorreoListoCerrar();
        if (isNaN(idx) || idx < 0) return;
        correosEnviarIndividual(idx);
    }

    function _feCorreoListoEnviarDespues() {
        var idx = _feCorreoListoGuardarCorreoEditado();
        _feCorreoListoCerrar();
        if (isNaN(idx) || idx < 0) return;
        // El documento ya quedó guardado con estado 'pendiente' (default
        // de _correosExtraerDocumento) — solo se avisa dónde encontrarlo
        // después (Sección 5/9).
        showToast('Documento guardado como pendiente. Podrás enviarlo luego desde "Correo".', 'info');
        _feCorreoActualizarStats();
        _feCorreoRefreshActiveTab();
    }

    // ════════════════════════════════════════════════════════════════════
    // AGREGADO — Envío por WhatsApp Web desde el modal "Documento listo
    // para enviar".
    // ────────────────────────────────────────────────────────────────────
    // El modal ahora tiene dos bloques independientes: correo (lógica de
    // siempre, sin cambios) y WhatsApp. «Enviar por WhatsApp» valida el
    // teléfono, localiza el JSON y el PDF de ESTA venta (reutiliza el mismo
    // IPC que usa el correo: resolverAdjuntosCorreo), y muestra un asistente
    // dentro del mismo modal. «Continuar en WhatsApp» abre el enlace oficial
    // de WhatsApp Web con el mensaje escrito (nunca enviado) y muestra los
    // dos archivos en su carpeta para que el usuario los adjunte a mano.
    // FiscalSync no manipula WhatsApp Web ni envía nada por su cuenta, y no
    // copia, mueve ni renombra ningún documento (el respaldo queda intacto).
    // ════════════════════════════════════════════════════════════════════
    var FE_WA_MENSAJE_DEFECTO = 'Buen día. Le compartimos los documentos correspondientes a su venta. Adjuntamos los archivos para su correspondiente revisión.';
    var _feWaEstado = null; // { idx, digits, jsonPath, pdfPath } — solo mientras el asistente está abierto

    function _feWaEl(id) { return document.getElementById(id); }

    // Deja el teléfono solo en dígitos (con código de país) y lo valida.
    // Acepta "+503 7000-0000", "(503) 7000 0000", "00503 70000000", etc.
    function _feWaNormalizarTelefono(raw) {
        var s = String(raw == null ? '' : raw).trim();
        if (!s) return { ok: false, vacio: true, motivo: 'Este documento no incluye un número telefónico.' };
        if (/[^\d\s+\-().]/.test(s)) return { ok: false, motivo: 'El número solo puede contener dígitos, espacios, guiones y el signo +.' };
        var d = s.replace(/\D/g, '');
        if (/^\s*00/.test(s)) d = d.slice(2);
        // Un número de 8 dígitos es un número local de El Salvador: se asume
        // siempre el código de país 503.
        var asumido503 = false;
        if (d.length === 8) { d = '503' + d; asumido503 = true; }
        if (d.indexOf('503') === 0 && d.length !== 11) return { ok: false, motivo: 'Un número de El Salvador debe ser 503 + 8 dígitos.' };
        if (d.length < 10 || d.length > 15) return { ok: false, motivo: 'El número no tiene un formato válido (ej. 7000-0000 o +503 7000-0000).' };
        return { ok: true, digits: d, formato: _feWaFormatear(d), asumido503: asumido503 };
    }

    function _feWaFormatear(d) {
        if (d.indexOf('503') === 0 && d.length === 11) return '+503 ' + d.slice(3, 7) + '-' + d.slice(7);
        return '+' + d;
    }

    function _feWaNombreArchivo(p) {
        p = String(p || '');
        var sep = p.indexOf('\\') > -1 ? '\\' : '/';
        return p.substring(p.lastIndexOf(sep) + 1);
    }

    // Evita mezclar documentos de ventas distintas: el .json y el .pdf de
    // una misma venta comparten nombre base (ver _feCorreoBaseNameNormal).
    function _feWaMismaVenta(jsonPath, pdfPath, doc) {
        var a = _feCorreoBaseNameNormal(_feWaNombreArchivo(jsonPath)).toLowerCase();
        var b = _feCorreoBaseNameNormal(_feWaNombreArchivo(pdfPath)).toLowerCase();
        if (a === b) return true;
        var cg = String((doc && doc.codigoGeneracion) || '').toLowerCase();
        return !!cg && a.indexOf(cg) > -1 && b.indexOf(cg) > -1;
    }

    // AGREGADO — El teléfono del destinatario ahora son dos campos (código de
    // país + número, mismo diseño que "Enviar Documentación"). Estas dos
    // funciones arman/desarman el texto que ya entiende _feWaNormalizarTelefono,
    // por lo que la validación y el envío siguen exactamente igual.
    function _feWaLeerTelefono() {
        var cod = String(_feWaEl('feWaTelefonoCodigo').value || '').trim();
        var num = String(_feWaEl('feWaTelefonoNumero').value || '').trim();
        if (!num) return ''; // vacío: se muestra el aviso "no incluye un número telefónico"
        return '+' + cod + ' ' + num;
    }

    function _feWaEscribirTelefono(raw) {
        var inCod = _feWaEl('feWaTelefonoCodigo');
        var inNum = _feWaEl('feWaTelefonoNumero');
        // Guion automático: reutiliza el helper de FEReportes.js (el mismo de Enviar Documentación).
        if (typeof window._feTelefonoEnlazarFormato === 'function') window._feTelefonoEnlazarFormato(inNum, inCod);

        var tel = _feWaNormalizarTelefono(raw);
        var cod = '503';
        var num = String(raw == null ? '' : raw);
        if (tel.ok) {
            // Solo cambia cómo se muestra: el número que se envía es el mismo (código + número en dígitos).
            var d = tel.digits;
            if (d.indexOf('503') === 0)              { cod = '503';         num = d.slice(3); }
            else if (/^50[1-9]/.test(d))             { cod = d.slice(0, 3); num = d.slice(3); }
            else if (d.length === 11 && d.charAt(0) === '1') { cod = '1';   num = d.slice(1); }
            else                                     { cod = d.slice(0, 2); num = d.slice(2); }
        }
        inCod.value = cod;
        inNum.value = (typeof window._feTelefonoFormatear === 'function') ? window._feTelefonoFormatear(cod, num) : num;
    }

    // Deja el modal en su vista principal y llena el bloque de WhatsApp.
    // Si la empresa no tiene correo configurado, solo el bloque de correo
    // queda deshabilitado; WhatsApp sigue disponible.
    function _feWaPrepararModal(doc) {
        _feWaEstado = null;
        _feWaEl('feCorreoListoVista').style.display = '';
        _feWaEl('feWaPanel').style.display = 'none';
        _feWaEl('feCorreoListoFooter').style.display = '';

        var emp      = _correosGetEmpresaActiva();
        var correoOk = !!(emp && emp.correosActivo);
        var inpC     = _feWaEl('feCorreoListoCorreo');
        var btnC     = _feWaEl('feCorreoListoBtnEnviar');
        var avisoC   = _feWaEl('feCorreoListoCorreoAviso');
        var btnDesp  = _feWaEl('feCorreoListoBtnDespues');
        var btnX     = _feWaEl('feCorreoListoBtnX');

        inpC.disabled = !correoOk;
        btnC.disabled = !correoOk;
        btnC.style.opacity = correoOk ? '' : '0.45';
        btnC.style.cursor  = correoOk ? '' : 'not-allowed';
        avisoC.textContent = correoOk
            ? 'Detectado automáticamente desde el documento. Puedes corregirlo antes de enviar — el cambio aplica solo a este envío.'
            : 'El correo no está configurado para esta empresa, por eso este envío no está disponible. Puedes usar WhatsApp.';
        avisoC.style.color = correoOk ? 'var(--rp-text-secondary)' : 'var(--rp-error)';

        // Con correo configurado, "X" y "Enviar después" siguen haciendo lo
        // de siempre (guardar pendiente y avisarlo). Sin correo configurado
        // no hay nada que dejar pendiente: solo cierran el modal.
        if (correoOk) {
            btnDesp.textContent = 'Enviar después';
            btnDesp.onclick = function() { _feCorreoListoEnviarDespues(); };
            btnX.onclick    = function() { _feCorreoListoEnviarDespues(); };
        } else {
            btnDesp.textContent = 'Cerrar';
            btnDesp.onclick = function() { _feCorreoListoCerrar(); };
            btnX.onclick    = function() { _feCorreoListoCerrar(); };
        }

        _feWaEscribirTelefono(doc.telefonoCliente || '');
        _feWaTelefonoCambio();
    }

    // Valida el teléfono mientras se escribe y habilita/deshabilita SOLO
    // el botón de WhatsApp.
    function _feWaTelefonoCambio() {
        var r     = _feWaNormalizarTelefono(_feWaLeerTelefono());
        var aviso = _feWaEl('feWaAviso');
        var btn   = _feWaEl('feWaBtnAbrir');
        if (r.ok) {
            aviso.textContent = (r.asumido503 ? 'Se asumió el código de país 503 (El Salvador): ' + r.formato + '. ' : 'Número listo. ')
                + 'Se abrirá WhatsApp Web con este número; el cambio aplica solo a este envío.';
            aviso.style.color = 'var(--rp-text-secondary)';
        } else {
            aviso.textContent = r.motivo + (r.vacio ? ' Puedes escribirlo aquí para usar WhatsApp.' : '');
            aviso.style.color = 'var(--rp-error)';
        }
        btn.disabled      = !r.ok;
        btn.style.opacity = r.ok ? '' : '0.45';
        btn.style.cursor  = r.ok ? '' : 'not-allowed';
    }

    // Misma resolución de rutas que usa el envío por correo (IPC ya
    // existente), pero devolviendo qué archivos existen realmente.
    function _feWaResolverArchivos(doc, cb) {
        if (!window.electronAPI || !window.electronAPI.resolverAdjuntosCorreo) {
            cb({ error: 'No se pudo comprobar la existencia de los documentos.' });
            return;
        }
        var c   = _correosContextoActivo();
        var emp = empresas.find(function(e) { return e.id === c.empresaId; });
        window.electronAPI.resolverAdjuntosCorreo({
            pdfPath:       doc.pdfPath  || '',
            jsonPath:      doc.jsonPath || '',
            mesLabel:      MONTH_NAMES[c.mes] + ' ' + c.anio,
            empresaNombre: emp ? emp.razon : 'Empresa',
            codigoBase:    doc.codigoGeneracion || ''
        }).then(cb).catch(function(e) {
            cb({ error: (e && e.message) || 'No se pudo comprobar la existencia de los documentos.' });
        });
    }

    // Lee el .json de la venta (mismo IPC que ya usa el resto del módulo).
    function _feWaLeerJson(jsonPath, cb) {
        var sep      = jsonPath.indexOf('\\') > -1 ? '\\' : '/';
        var carpeta  = jsonPath.substring(0, jsonPath.lastIndexOf(sep));
        var nombre   = jsonPath.substring(jsonPath.lastIndexOf(sep) + 1);
        var api = (window.fiscalAPI && window.fiscalAPI.readJson) ? window.fiscalAPI
                : ((window.electronAPI && window.electronAPI.readJson) ? window.electronAPI : null);
        if (!api) { cb(null); return; }
        api.readJson(carpeta, nombre).then(function(j) { cb(j && !j.error ? j : null); }).catch(function() { cb(null); });
    }

    // Datos del mensaje, tomados del .json de la venta. Reutiliza
    // _correosExtraerDocumento (tipo, número, receptor); el emisor y el monto
    // total se leen del mismo JSON. Si el JSON no trae el emisor, se usa la
    // empresa activa (que es quien emite).
    function _feWaDatosMensaje(json, jsonPath) {
        if (!json) return null;
        var base    = _correosExtraerDocumento(json, _feWaNombreArchivo(jsonPath));
        var emisorO = json.emisor  || (json.dteJson && json.dteJson.emisor)  || {};
        var resumen = json.resumen || (json.dteJson && json.dteJson.resumen) || {};

        var emisor = String(emisorO.nombre || emisorO.nombreComercial || '').trim();
        if (!emisor) {
            try {
                var c   = _correosContextoActivo();
                var emp = empresas.find(function(e) { return e.id === c.empresaId; });
                emisor = emp ? String(emp.razon || '').trim() : '';
            } catch (e) { emisor = ''; }
        }

        var receptor = (base.nombreCliente && base.nombreCliente !== 'Sin nombre') ? base.nombreCliente : '';
        var montoNum = [resumen.totalPagar, resumen.montoTotalOperacion, resumen.totalComprobante]
            .map(function(v) { return parseFloat(v); })
            .filter(function(v) { return !isNaN(v) && v > 0; })[0];
        var monto = montoNum != null ? montoNum.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';

        return { receptor: receptor, emisor: emisor, tipo: base.tipo || '', numero: base.numDoc || '', monto: monto };
    }

    // Mensaje prellenado (editable por el usuario antes de abrir WhatsApp).
    // Si algún dato no existe en el JSON, esa línea simplemente se omite.
    function _feWaArmarMensaje(d) {
        var L = [];
        L.push(d.receptor ? 'Buen día, ' + d.receptor + '.' : 'Buen día.');
        L.push('Le compartimos los documentos correspondientes a su venta' + (d.emisor ? ', emitidos por ' + d.emisor : '') + '.');
        L.push('');
        L.push('Detalles del documento:');
        if (d.tipo)     L.push('• Tipo de documento: ' + d.tipo);
        if (d.numero)   L.push('• Número de documento: ' + d.numero);
        if (d.emisor)   L.push('• Emisor: ' + d.emisor);
        if (d.receptor) L.push('• Receptor: ' + d.receptor);
        if (d.monto)    L.push('• Monto total: $' + d.monto);
        L.push('');
        L.push('Adjuntamos los archivos correspondientes (PDF y JSON) para su revisión y respaldo.');
        L.push('Agradecemos su preferencia. ¡Que tenga un excelente día!');
        return L.join('\n');
    }

    // «Enviar por WhatsApp»: valida y muestra el asistente dentro del mismo modal.
    function _feWaAbrirAsistente() {
        var idx  = parseInt(_feWaEl('feCorreoListoIndex').value, 10);
        var docs = _correosLoadDocs();
        var doc  = docs[idx];
        if (isNaN(idx) || !doc) { showToast('No se encontró el documento seleccionado.', 'error'); return; }

        var tel = _feWaNormalizarTelefono(_feWaLeerTelefono());
        if (!tel.ok) { showToast(tel.motivo, 'error'); return; }

        var btn = _feWaEl('feWaBtnAbrir');
        btn.disabled = true;
        _feWaResolverArchivos(doc, function(res) {
            _feWaTelefonoCambio(); // restablece el estado del botón

            if (!res || res.error) {
                showToast((res && res.error) || 'No se pudo comprobar la existencia de los documentos.', 'error');
                return;
            }
            var faltan = [];
            if (!res.jsonPath) faltan.push('JSON');
            if (!res.pdfPath)  faltan.push('PDF');
            if (faltan.length) {
                showToast('No se encontró el ' + faltan.join(' ni el ') + ' de este documento. No se puede continuar con el envío por WhatsApp.', 'error');
                return;
            }
            if (!_feWaMismaVenta(res.jsonPath, res.pdfPath, doc)) {
                showToast('El JSON y el PDF no corresponden a la misma venta. No se puede continuar con el envío por WhatsApp.', 'error');
                return;
            }

            _feWaLeerJson(res.jsonPath, function(json) {
                var datosMsg = _feWaDatosMensaje(json, res.jsonPath);
                var mensajeInicial = datosMsg ? _feWaArmarMensaje(datosMsg) : FE_WA_MENSAJE_DEFECTO;

                _feWaEstado = { idx: idx, digits: tel.digits, jsonPath: res.jsonPath, pdfPath: res.pdfPath };

                _feWaEl('feWaPanelCliente').textContent  = doc.nombreCliente || '—';
                _feWaEl('feWaPanelTelefono').textContent = tel.formato;
                _feWaEl('feWaMensaje').value = mensajeInicial;

                var lista = _feWaEl('feWaPanelArchivos');
                lista.innerHTML = '';
                [['JSON', res.jsonPath], ['PDF', res.pdfPath]].forEach(function(par) {
                    var fila = document.createElement('div');
                    fila.style.cssText = 'display:flex;align-items:center;gap:10px;padding:5px 10px;border:1px solid var(--rp-border);border-radius:8px;';
                    var ok = document.createElement('span');
                    ok.textContent = '✓';
                    ok.style.cssText = 'color:var(--rp-success);font-weight:700;font-size:13px;flex-shrink:0;';
                    var tipo = document.createElement('span');
                    tipo.textContent = par[0];
                    tipo.style.cssText = 'font-size:10px;font-weight:700;letter-spacing:.08em;color:var(--rp-text-secondary);flex-shrink:0;width:34px;';
                    var nombre = document.createElement('span');
                    nombre.textContent = _feWaNombreArchivo(par[1]);
                    nombre.style.cssText = 'font-size:11px;font-family:monospace;color:var(--rp-text-primary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;';
                    nombre.title = par[1];
                    fila.appendChild(ok); fila.appendChild(tipo); fila.appendChild(nombre);
                    lista.appendChild(fila);
                });

                _feWaEl('feCorreoListoVista').style.display = 'none';
                _feWaEl('feCorreoListoFooter').style.display = 'none';
                _feWaEl('feWaPanel').style.display = 'block';
            });
        });
    }

    function _feWaVolver() {
        _feWaEstado = null;
        _feWaEl('feWaPanel').style.display = 'none';
        _feWaEl('feCorreoListoVista').style.display = '';
        _feWaEl('feCorreoListoFooter').style.display = '';
    }

    // ════════════════════════════════════════════════════════════════════
    // CAMBIO — Envío por WhatsApp: pegado automático, notificaciones por etapas
    // y registro SOLO cuando se confirma el Enter.
    // main.js ('fe-whatsapp-abrir') copia los documentos, abre WhatsApp Web, pega
    // solo (Ctrl+V automático) y vigila el Enter; cada etapa llega aquí por
    // fiscalAPI.onWhatsAppProgreso. Estas funciones las comparte también
    // FEReportes.js («Enviar Documentación» por WhatsApp). Las notificaciones usan
    // showToast con una sola tarjeta que se actualiza (category + replace).
    // ════════════════════════════════════════════════════════════════════
    var _feWaSuscripciones = {};      // ref → { onEnter }
    var _feWaListenerInstalado = false;

    function _feWaNuevaRef() {
        return 'wa-' + Date.now() + '-' + Math.random().toString(36).slice(2, 7);
    }

    function _feWaToast(msg, tipo, duracion) {
        showToast(msg, tipo || 'info', { title: 'WhatsApp Web', category: 'fe-whatsapp', replace: true, duration: duracion || 4000 });
    }

    function _feWaSuscribir(ref, onEnter) {
        _feWaSuscripciones[ref] = { onEnter: onEnter };
        if (!_feWaListenerInstalado && window.fiscalAPI && typeof window.fiscalAPI.onWhatsAppProgreso === 'function') {
            window.fiscalAPI.onWhatsAppProgreso(_feWaManejarProgreso);
            _feWaListenerInstalado = true;
        }
    }

    function _feWaDesuscribir(ref) { delete _feWaSuscripciones[ref]; }

    function _feWaManejarProgreso(d) {
        if (!d || !_feWaSuscripciones[d.ref]) return;
        var s = _feWaSuscripciones[d.ref];
        switch (d.etapa) {
            case 'preparando':    _feWaToast('Preparando los documentos…', 'info', 6000); break;
            case 'abriendo':      _feWaToast('Abriendo el chat de WhatsApp Web…', 'info', 8000); break;
            case 'esperando':     _feWaToast('Esperando a que se abra WhatsApp Web…', 'info', 8000); break;
            case 'cargando':      _feWaToast('Cargando el chat de WhatsApp…', 'info', 8000); break;
            case 'pegado':        _feWaToast('Documentos pegados en el chat. Revisa y presiona Enter para enviar.', 'info', 6000); break;
            case 'manual':        _feWaToast('No se pudo pegar automáticamente. Los documentos siguen copiados: presiona Ctrl+V en el chat y luego Enter.', 'warning', 8000); break;
            case 'pegado-manual': _feWaToast('Documentos pegados. Presiona Enter para enviar.', 'info', 6000); break;
            case 'enviado':
                _feWaDesuscribir(d.ref);
                try { if (s.onEnter) s.onEnter(); } catch (e) { console.warn('[FE WhatsApp] No se pudo registrar el envío:', e); }
                _feWaToast('Envío por WhatsApp confirmado y registrado en el historial.', 'success', 5000);
                break;
            case 'expiro':
                _feWaDesuscribir(d.ref);
                _feWaToast('No se detectó el envío en WhatsApp (Enter). El documento sigue pendiente y no se registró.', 'warning', 8000);
                break;
            case 'error':
                _feWaDesuscribir(d.ref);
                _feWaToast('No se pudo vigilar el envío en WhatsApp. El documento sigue pendiente y no se registró.', 'warning', 8000);
                break;
            case 'cancelado':
                _feWaDesuscribir(d.ref); // lo reemplazó otro envío por WhatsApp: se ignora en silencio
                break;
        }
    }

    // Marca el documento como enviado por WhatsApp y deja la entrada en el historial
    // (el mismo que usa el correo, vía _correosRegistrarEnHistorial). Se llama SOLO al
    // confirmarse el Enter. El documento se ubica por número + JSON (no por posición).
    function _feWaRegistrarEnvioDoc(snap, destino) {
        try {
            var docs = _correosLoadDocs();
            var pos = -1;
            for (var k = 0; k < docs.length; k++) {
                if (docs[k].numDoc === snap.numDoc && docs[k].jsonPath === snap.jsonPath) { pos = k; break; }
            }
            if (pos >= 0) {
                docs[pos].estado = 'enviado';
                docs[pos].enviadoPor = 'whatsapp';
                docs[pos].fechaEnvio = new Date().toISOString();
                _correosSaveDocs(docs);
            }
            if (typeof _correosRegistrarEnHistorial === 'function') {
                var base = pos >= 0 ? docs[pos] : snap;
                _correosRegistrarEnHistorial(Object.assign({}, base, { correoCliente: destino, estado: 'enviado' }), true, '');
            }
            _feCorreoActualizarStats();
            _feCorreoRefreshActiveTab();
        } catch (eWa) { console.warn('[FE Correo] No se pudo marcar el envío por WhatsApp:', eWa); }
    }

    // «Continuar en WhatsApp»: copia los documentos, abre WhatsApp Web (mensaje
    // escrito, sin enviar), pega solo y espera tu Enter para registrar el envío.
    function _feWaContinuar() {
        if (!_feWaEstado) return;
        if (!window.fiscalAPI || !window.fiscalAPI.abrirWhatsAppFE) {
            showToast('Esta versión de FiscalSync no puede abrir WhatsApp Web.', 'error');
            return;
        }
        var btn = _feWaEl('feWaBtnContinuar');
        btn.disabled = true;
        var _waSnap    = Object.assign({}, _correosLoadDocs()[_feWaEstado.idx] || {}); // antes de cerrar el modal
        var _waDestino = 'WhatsApp ' + _feWaFormatear(_feWaEstado.digits);
        var _waRef     = _feWaNuevaRef();
        _feWaSuscribir(_waRef, function() { _feWaRegistrarEnvioDoc(_waSnap, _waDestino); });
        _feWaToast('Preparando los documentos…', 'info', 6000);
        window.fiscalAPI.abrirWhatsAppFE({
            telefono: _feWaEstado.digits,
            mensaje:  _feWaEl('feWaMensaje').value,
            archivos: [_feWaEstado.jsonPath, _feWaEstado.pdfPath],
            ref:      _waRef
        }).then(function(res) {
            btn.disabled = false;
            if (res && res.ok) {
                // WhatsApp Web ya se abrió: se cierra el modal de envío (y el panel «Envíos»
                // si estaba abierto). El documento NO se marca aún: solo al confirmarse el Enter.
                _feCorreoListoCerrar();
                _feCorreoCerrarDropdown();
                if (!res.copiados) {
                    _feWaDesuscribir(_waRef);
                    showToast('Se abrió WhatsApp Web. Adjunta el JSON y el PDF (se mostró su carpeta) y confirma el envío desde WhatsApp. Este envío no se registrará automáticamente.', 'warning', { title: 'WhatsApp Web', details: res.detalleCopia ? ('No se pudo copiar al portapapeles: ' + res.detalleCopia) : '' });
                }
            } else {
                _feWaDesuscribir(_waRef);
                showToast('No se pudo abrir WhatsApp Web. Tus documentos y respaldos no se modificaron.', 'error', {
                    title: 'WhatsApp Web',
                    details: (res && res.error) || ''
                });
            }
        }).catch(function(e) {
            btn.disabled = false;
            _feWaDesuscribir(_waRef);
            showToast('No se pudo abrir WhatsApp Web. Tus documentos y respaldos no se modificaron.', 'error', {
                title: 'WhatsApp Web',
                details: (e && e.message) || ''
            });
        });
    }

    // Botón «WhatsApp» de cada fila del panel «Envíos»: abre el MISMO modal
    // «Documento listo para enviar» (teléfono ya cargado desde el JSON) y pasa
    // directo al asistente. Si el teléfono falta o es inválido, avisa y el modal
    // queda en su vista principal para poder corregirlo.
    function _feWaDesdeLista(idx) {
        var doc = _correosLoadDocs()[idx];
        if (!doc) { showToast('No se encontró el documento en la lista.', 'error'); return; }
        _feCorreoAbrirModalListoParaEnviar(idx);
        _feWaAbrirAsistente();
    }

    // AGREGADO NUEVO (Cambio 03, Caso 2) — mueve Correo al slot de Clientes
    // (right:12px) cuando Clientes está cerrado, o lo regresa a su
    // posición original (right:402px, por CSS base) cuando Clientes está
    // abierto. Solo actúa sobre #feCorreoDropdown; no toca Clientes.
    function _feCorreoActualizarPosicion() {
        var dd = document.getElementById('feCorreoDropdown');
        if (!dd) return;
        var clientes = document.getElementById('feClientesDropdown');
        var clientesAbierto = !!(clientes && clientes.classList.contains('open'));
        dd.classList.toggle('fe-cor-shifted', !clientesAbierto);
    }

    // ════════════════════════════════════════════════════════════════════
    // Proyecto FiscalSync FE — funciones básicas de gestión y envío para
    // el panel compacto de Correo. No se construyó una pantalla aparte
    // ("Correos" completo, con historial extendido y plantillas
    // editables): este panel es la ÚNICA interfaz de correo del proyecto,
    // así que se le agregan aquí las acciones que antes solo vivían en la
    // pantalla completa (correosScreen), reutilizando el mismo motor de
    // Correo.js (_correosLoadDocs/_correosSaveDocs, _correosContextoActivo,
    // etc. — ver Correo.js). No hay "apartado de plantillas": el HTML del
    // correo lo arma siempre el sistema (_correosPlantillaAzulHtml).
    // ════════════════════════════════════════════════════════════════════

    // Selecciona una carpeta y agrega los JSON que encuentre (con su PDF si
    // ya existe junto a él) a la lista de Documentos — para los casos en
    // que un documento no se detectó solo (por ejemplo, generado en una
    // sesión anterior antes de tener la app abierta). Reutiliza tal cual
    // correosSincronizarJsons(), que ya sabe pedir la carpeta por IPC y
    // procesar los archivos encontrados.
    function _feCorreoSincronizarCarpeta() {
        correosSincronizarJsons();
        // correosSincronizarJsons() es asíncrono (espera la respuesta del
        // diálogo de carpeta); se refresca el panel un momento después,
        // una vez que _correosFinalizarCarga ya guardó los documentos.
        setTimeout(function() {
            _feCorreoActualizarStats();
            _feCorreoRefreshActiveTab();
        }, 600);
    }

    // AGREGADO — Sincroniza los documentos de la carpeta de Facturación de
    // la empresa activa (botón de carpeta del panel Correo), SIN diálogo de
    // carpeta. main.js (fe-correos-listar-documentos) lista los .json de
    // Facturacion/[Tipo]/[DD-MM-AAAA]/ con su .pdf; aquí se leen con el mismo
    // readJson que ya usa _feCorreoProcesarDocumentoListo y se arman con
    // _correosExtraerDocumento. Un documento que ya está en la lista (cualquier
    // estado) no se duplica: solo se completan sus adjuntos. Uno que no está
    // en la lista pero tiene un envío exitoso en el historial se cuenta como
    // "ya enviado" y no se carga. El resto entra como 'pendiente'.
    // La mezcla y el guardado se hacen una sola vez al final, recargando la
    // lista, para no pisar cambios hechos mientras se leían los archivos.
    var _feCorreoSincronizando = false;

    function _feCorreoSincronizarFacturacion() {
        if (_feCorreoSincronizando) return;
        if (!window.electronAPI || !window.electronAPI.listarDocumentosCorreoFE || !window.electronAPI.readJson) {
            showToast('No se detectó canal Electron. Verifica preload.js y reinicia la app.', 'error');
            return;
        }
        var emp = _correosGetEmpresaActiva();
        if (!emp || !emp.razon) { showToast('No se pudo determinar la empresa activa.', 'error'); return; }
        var empresaId = _correosContextoActivo().empresaId;

        _feCorreoSincronizando = true;
        var btn = document.getElementById('feCorreoSyncBtn');
        if (btn) btn.disabled = true;
        function terminar() {
            _feCorreoSincronizando = false;
            if (btn) btn.disabled = false;
        }

        window.electronAPI.listarDocumentosCorreoFE({ empresaNombre: emp.razon }).then(function(res) {
            if (!res || res.error) {
                showToast('No se pudo leer la carpeta de Facturación' + (res && res.error ? ': ' + res.error : '.'), 'error');
                terminar();
                return;
            }
            var archivos = res.documentos || [];
            if (archivos.length === 0) {
                showToast('No se encontraron documentos en la carpeta de Facturación de esta empresa.', 'info');
                terminar();
                return;
            }

            showToast('Sincronizando ' + archivos.length + ' documento(s)…', 'info');

            // Fase 1: leer cada .json (uno por vez) y armar el documento.
            var leidos = [];
            function leerSiguiente(i) {
                if (i >= archivos.length) { aplicar(); return; }
                var jsonPath = archivos[i].jsonPath;
                var pdfPath  = archivos[i].pdfPath || '';
                var sep        = jsonPath.indexOf('\\') > -1 ? '\\' : '/';
                var fileName   = jsonPath.substring(jsonPath.lastIndexOf(sep) + 1);
                var folderPath = jsonPath.substring(0, jsonPath.lastIndexOf(sep));
                window.electronAPI.readJson(folderPath, fileName).then(function(json) {
                    if (json && !json.error) {
                        var doc = _correosExtraerDocumento(json, fileName);
                        // Sin tipoDte no es un documento emitido (por ejemplo, un evento de invalidación).
                        if (doc && doc.numDoc && doc.tipoCodigo) {
                            doc.jsonPath = jsonPath;
                            doc.pdfPath  = pdfPath;
                            leidos.push(doc);
                        }
                    }
                }).catch(function() { /* JSON ilegible: se omite */ }).then(function() {
                    leerSiguiente(i + 1);
                });
            }

            // Fase 2: mezclar con la lista y el historial actuales y guardar una vez.
            function aplicar() {
                try {
                    if (_correosContextoActivo().empresaId !== empresaId) {
                        showToast('La empresa activa cambió durante la sincronización. Vuelve a intentarlo.', 'error');
                        return;
                    }
                    var docs = _correosLoadDocs();
                    var hist = _correosLoadHist();
                    var enviadosHist = {};
                    hist.forEach(function(h) { if (h && h.ok && h.documento) enviadosHist[h.documento] = true; });

                    var cargados = 0, yaEnviados = 0, yaEnLista = 0, sinPdf = 0, cambio = false;
                    var vistos = {}; // mismo numDoc repetido en varias carpetas: se cuenta una sola vez

                    leidos.forEach(function(doc) {
                        if (vistos[doc.numDoc]) return;
                        vistos[doc.numDoc] = true;

                        var existente = docs.find(function(d) { return d.numDoc === doc.numDoc; });
                        if (existente) {
                            yaEnLista++;
                            if (!existente.jsonPath && doc.jsonPath) { existente.jsonPath = doc.jsonPath; cambio = true; }
                            if (!existente.pdfPath  && doc.pdfPath)  { existente.pdfPath  = doc.pdfPath;  cambio = true; }
                            if (!existente.codigoGeneracion && doc.codigoGeneracion) { existente.codigoGeneracion = doc.codigoGeneracion; cambio = true; }
                            return;
                        }
                        if (enviadosHist[doc.numDoc]) { yaEnviados++; return; }

                        doc.estado = 'pendiente';
                        docs.push(doc);
                        cargados++;
                        if (!doc.pdfPath) sinPdf++;
                    });

                    if (cargados > 0 || cambio) _correosSaveDocs(docs);
                    _feCorreoActualizarStats();
                    _feCorreoRefreshActiveTab();

                    var msg = cargados + ' cargados, ' + yaEnviados + ' ya enviados, ' + yaEnLista + ' ya estaban en la lista';
                    if (sinPdf > 0) msg += ' (' + sinPdf + ' sin PDF: falta el archivo .pdf)';
                    showToast(msg, cargados > 0 ? 'success' : 'info');
                } catch (e) {
                    showToast('Error al sincronizar: ' + e.message, 'error');
                } finally {
                    terminar();
                }
            }

            leerSiguiente(0);
        }).catch(function(e) {
            showToast('No se pudo leer la carpeta de Facturación: ' + (e && e.message ? e.message : e), 'error');
            terminar();
        });
    }

    // Envía todos los documentos pendientes uno por uno, reutilizando tal
    // cual correosEnviarMasivo() (mismo SMTP, misma plantilla HTML, mismo
    // historial). Esa función ya actualiza el badge de "Correo" sola
    // (correosActualizarStats también escribe en feCorreoBadgePendientes);
    // aquí solo se refresca además la lista visible del panel compacto
    // mientras dura el envío, ya que correosEnviarMasivo no conoce el
    // panel de Facturación Electrónica.
    function _feCorreoEnviarTodosPendientes() {
        var pend = _correosLoadDocs().some(function(d) { return d.estado !== 'enviado'; });
        if (!pend) { showToast('No hay documentos pendientes de envío', 'info'); return; }
        correosEnviarMasivo();
        var poll = setInterval(function() {
            _feCorreoRefreshActiveTab();
            var enCurso = _correosLoadDocs().some(function(d) { return d.estado === 'enviando'; });
            if (!enCurso) { clearInterval(poll); _feCorreoRefreshActiveTab(); }
        }, 700);
    }

    // Vacía el historial de envíos de esta empresa/mes. Reutiliza
    // correosLimpiarHistorial() tal cual (incluye su propio fsConfirm de
    // confirmación); esa función ya refresca el panel compacto por dentro
    // (ver el ajuste en Correo.js).
    function _feCorreoLimpiarHistorial() {
        correosLimpiarHistorial();
    }