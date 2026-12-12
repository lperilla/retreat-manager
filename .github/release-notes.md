## Novedades

- **Cartas externas:** cada participante tiene un contador de cartas que no llegan por el buzón (en mano, correo postal…). Se registra en **Cartas** con los botones − y +, y se suma al total. El listado distingue **Del buzón**, **Externas** y **Total**; los indicadores «Más», «Menos», «Pocas» y «Sin cartas» cuentan el total.
- **Nuevos indicadores en el Dashboard:** cartas del buzón de participantes activos, cartas externas y el total de ambas. Junto al nombre de cada participante se ve su mesa.
- **«No es una carta»:** los correos que no son cartas se marcan a mano, se etiquetan en Gmail y salen de la bandeja de entrada; se pueden devolver con «Sí es una carta».
- **Lectura completa del buzón más rápida:** lista todos los correos, descarga solo los nuevos y retira del sistema los que ya no están en Gmail. Hay una opción para volver a descargar también las ya guardadas.
- **Modo claro, oscuro o del sistema** en la barra superior.
- **Botones con iconos** y estilos coherentes (principal, secundario, cancelar, eliminar) en toda la aplicación.
- **Logo del retiro** en la cabecera, **Configuración** dividida en secciones e **impresión** de adjuntos con cada documento en su propia hoja.

## Qué descargar

Solo se instala en **un ordenador, el servidor**. Los demás entran con el navegador y no instalan nada.

| Ordenador servidor | Archivo |
|---|---|
| Windows 10 u 11 (64 bits) | `RetreatManager-Setup-{{VERSION}}.exe` |
| Ubuntu, Debian, Linux Mint | `retreat-manager_{{VERSION}}_amd64.deb` |
| Otras distribuciones de Linux | `RetreatManager-{{VERSION}}-x86_64.AppImage` |

**Actualizar desde una versión anterior:** con la aplicación cerrada, instala la versión nueva encima. Los datos se conservan.

## Cómo empezar

1. **Instalar el servidor:** [guía de instalación del servidor](https://github.com/lperilla/retreat-manager/blob/main/docs/INSTALACION-SERVIDOR.md).
2. **Dar acceso a los demás:** la app muestra la dirección y el código de acceso en el título de la ventana y en **Archivo → Cómo entran los demás**.
3. **Usuarios:** [guía para usuarios](https://github.com/lperilla/retreat-manager/blob/main/docs/GUIA-USUARIOS.md).

## Avisos al instalar

- **Windows** puede mostrar «Windows protegió su PC» (el instalador no está firmado con un certificado comercial): **Más información → Ejecutar de todas formas**.
- **Google** puede mostrar «Google no ha verificado esta aplicación» al conectar Gmail: **Avanzado → Ir a Retreat Manager (no seguro)**. Es la aplicación que creas tú en Google Cloud.

## Estado de esta versión

- Probado con la batería de tests automáticos y a mano en el uso diario de la aplicación.
- Si Gmail envía una carta a spam y la rescatas a la bandeja de entrada, la búsqueda normal no la ve: usa **Volver a leer todo el buzón** en el menú de sincronizar.

## Comprobar la descarga (SHA-256)

```
{{SHA256SUMS}}
```

También están en el archivo `SHA256SUMS` adjunto.
