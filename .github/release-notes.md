## Novedades

- **Mejor identificación del destinatario de las cartas:**
  - Un asunto que es solo el nombre del participante («Jaime Sobejano de Pablo») ahora asigna la carta, con cualquier combinación de mayúsculas y tildes.
  - Se reconocen más fórmulas en el asunto y en el cuerpo: «Carta a…», «Mensaje a…», «Saludos a…», «Dedicada a…» y «Estimado/a…».
  - Si el asunto es ambiguo («Carta para Juan», con dos Juan) y el cuerpo nombra a uno completo («Querido Juan Pérez:»), la carta se asigna a ese.
- Si un nombre sigue siendo dudoso, la carta va a «Por revisar» con los candidatos sugeridos, como hasta ahora.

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
- Las cartas que ya estaban sincronizadas no se reasignan solas: siguen donde estaban hasta que se recalcule su asignación.
- Pendiente de probar a mano: instalación en Windows y en Linux.

## Comprobar la descarga (SHA-256)

```
{{SHA256SUMS}}
```

También están en el archivo `SHA256SUMS` adjunto.
