## Novedades de la versión 1.1.12

### Nuevas funciones
- Renombrar documentos DTE: nuevo interruptor en Administración → Sistema. Al activarlo, el PDF y el JSON de los documentos que descargues a partir de ese momento se guardan con un nombre corto y ordenado (por ejemplo, "DTE-14-000000000000002"). Los ceros del correlativo se conservan.
- El interruptor viene desactivado. Mientras esté así, los documentos se siguen guardando con su código de generación. La preferencia se conserva al cerrar el programa y aplica a todas las empresas.

### Mejoras
- El envío por correo y por WhatsApp ahora encuentra los documentos en cualquier mes de la empresa, con nombre corto o con código de generación, aunque la ruta guardada haya cambiado.
- Si no es posible renombrar un documento (por ejemplo, porque ya existe otro con el mismo nombre), se conserva su nombre original y se muestra el motivo en el aviso de descarga.
- Activar o desactivar el interruptor no cambia el nombre de los documentos que ya tenías guardados.

### Mejoras internas
- Protección al reorganizar documentos por mes: un documento ya no puede reemplazar a otro distinto que tenga el mismo nombre.
- La estructura de carpetas y el contenido de los PDF y JSON no cambian. Tus datos y configuraciones se conservan.