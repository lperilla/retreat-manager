## Novedades

- **Arreglo de las etiquetas de Gmail:** en Gmail en español, la etiqueta `Recibidos` coincide con el nombre de la bandeja de entrada y Gmail la rechazaba (`Invalid label name`), lo que bloqueaba el etiquetado de todas las cartas. Ya no se crea esa etiqueta: las cartas sin participante identificado se quedan en la bandeja de entrada y llevan solo **Revisar** si esperan a una persona.
- **Respuestas automáticas fuera de las cartas:** un mensaje que Gmail marca como automático por cabecera («fuera de la oficina», etc.) ya no cuenta como carta: no suma en los totales, no entra en «Por revisar», no sale en los lotes de impresión ni en la hoja de Drive y no recibe etiquetas. No se borra: aparece en **Por revisar → Respuestas automáticas**. Si solo lo sugiere el asunto, sigue siendo un aviso y la carta cuenta con normalidad.
- **Desglose de las cartas recibidas:** la tarjeta «Cartas recibidas» indica cuántas son de participantes activos, cuántas de participantes dados de baja y cuántas aún no tienen destinatario.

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
- Las etiquetas de Gmail (crear, aplicar e inicializar) se han comprobado con un buzón real. Las respuestas automáticas y el desglose de bajas solo con tests.
- Si Gmail envía una carta a spam y la rescatas a la bandeja de entrada, la búsqueda normal no la ve: usa **Volver a leer todo el buzón** en el menú de sincronizar.
- Pendiente de probar a mano: instalación en Linux.

## Comprobar la descarga (SHA-256)

```
{{SHA256SUMS}}
```

También están en el archivo `SHA256SUMS` adjunto.
