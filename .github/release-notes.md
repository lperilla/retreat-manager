## Novedades

- **Tildes y eñes correctas en las cartas:** algunos correos declaran una codificación antigua pero escriben en UTF-8, y el texto salía roto («dÃ­as», «Ãngel»). Ahora se leen bien.
- **Impresión con letra clara:** las cartas que no traen fuente propia se imprimen en sans-serif (Arial), como se ven en Gmail. Si el correo trae su propia fuente o color, también si está definida en el cuerpo del mensaje, se respeta.
- **Etiqueta de Gmail `Recibidos`:** la etiqueta de las cartas sin participante identificado pasa de `Recibido` a `Recibidos`. Solo aplica si tienes activadas las etiquetas de Gmail.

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

- Probado con la batería de tests automáticos.
- Las cartas que ya estaban sincronizadas con el texto roto no se corrigen solas: la sincronización no vuelve a descargar mensajes ya conocidos.
- Sin comprobar con un Gmail real que acepta una etiqueta de usuario llamada `Recibidos`; si falla, el error queda guardado y se reintenta en cada sincronización.
- Pendiente de probar a mano: instalación en Windows y en Linux.

## Comprobar la descarga (SHA-256)

```
{{SHA256SUMS}}
```

También están en el archivo `SHA256SUMS` adjunto.
