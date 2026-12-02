## Novedades

- **Fecha del retiro en las tarjetas:** las tarjetas de los participantes muestran las fechas del retiro bajo el nombre, en el formato más corto posible («12 al 14 de marzo de 2026»). Si el retiro no tiene fechas, la tarjeta queda como antes.
- **Hoja de cartas en Google Drive (opcional):** la aplicación puede mantener una hoja de Google con las cartas recibidas e impresas por participante, para que otras personas la vean sin entrar en la app. Se actualiza tras cada búsqueda automática y con «Actualizar ahora». Solo lleva nombres y números; se activa en **Configuración** y está apagada por defecto. Necesita conceder un permiso de Google y activar la API de Google Sheets en tu proyecto de Google Cloud.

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
- La hoja de Drive no se ha probado todavía con una cuenta de Google real: conviene activarla y comprobarla antes del retiro.
- Al terminar el retiro, la hoja se vacía junto con el resto de datos; si no se pudiera vaciar, hay que borrarla desde Drive.
- Pendiente de probar a mano: instalación en Windows y en Linux.

## Comprobar la descarga (SHA-256)

```
{{SHA256SUMS}}
```

También están en el archivo `SHA256SUMS` adjunto.
