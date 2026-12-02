## Novedades

- **Base de datos más segura:** los datos del retiro se guardan ahora en una base SQLite local. Cada cambio se escribe al instante, sin reescribir todo el archivo, y es más difícil perder datos si el ordenador se apaga de golpe.
- **Migración automática:** al abrir la versión nueva, los datos de la versión anterior se importan solos y se verifican. Los archivos antiguos se conservan.
- **Copia de seguridad, restauración y exportación a JSON** desde la línea de comandos (`npm run db:tools`).
- **Lectura de cartas más rápida:** el panel y los listados cargan mucho más ágiles cuando hay muchas cartas.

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

- Probado con la batería de tests automáticos y comprobado que Electron incluye SQLite.
- Pendiente de probar a mano: instalación y migración en Windows y en Linux, y la vista previa de las tarjetas en la app de escritorio.

## Comprobar la descarga (SHA-256)

```
{{SHA256SUMS}}
```

También están en el archivo `SHA256SUMS` adjunto.
