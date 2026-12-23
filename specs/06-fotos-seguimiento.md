# Spec 06 — Fotos del cuerpo en el seguimiento mensual

- **Estado:** Approved
- **Dependencias:** `/api/tracking-records` (PR #14, en `main`) y la web de seguimiento
  (PR #34 de `mgp-personal-proyect-front`, abierto).
- **Fecha:** 2026-12-23

**Objetivo:** Que cada registro de seguimiento guarde, además de los PDF, las fotos del
cuerpo que el usuario quiera, y que se vean en el orden en que se guardaron.

## Alcance

**Incluye:** añadir y quitar fotos al crear o editar un registro, verlas en el detalle,
y mostrar cuántas hay en el historial.

**No incluye:** poses fijas, reordenar, comparar meses, ni mostrarlas en la app móvil.

## Enfoques

1. **Elegido: campo `photos` en los endpoints actuales y columna jsonb `photos`.** Un solo
   guardado para todo el registro, con el mismo bloqueo y limpieza en R2 que los PDF.
   A cambio, hay un máximo de fotos por petición.
2. **Endpoint aparte, una foto por petición.** Sin máximo por guardado, pero el registro
   puede quedar a medias si falla una subida, y se pidió usar los endpoints creados.
3. **Tabla propia para las fotos.** Solo aportaría si hubiera que consultarlas sin su
   registro; aquí siempre se leen juntas.

## API

| Campo          | `POST`             | `PATCH`                                       |
| -------------- | ------------------ | --------------------------------------------- |
| `photos`       | Opcional, repetido | Opcional, repetido; se añaden al final        |
| `removePhotos` | No se acepta (400) | Opcional; ids separados por comas             |

- La respuesta suma `photos: [{ id, url }]`, en el orden guardado; `[]` si no hay.
- JPEG, PNG o WebP, comprobando también el contenido. Máximo 5 MB por foto y 10 por
  petición; el registro no tiene máximo. El tope existe porque los archivos pasan por la
  memoria del servidor.
- Un id de `removePhotos` que el registro no tiene se ignora: ya está quitada.
- Las fotos se borran de R2 al quitarlas, al eliminar el registro o si falla el guardado.
- Migración: columna `photos` jsonb, `NOT NULL DEFAULT '[]'`. Los registros existentes
  quedan sin fotos.

## Web

- **Formulario:** sección "Fotos del cuerpo (opcionales)", con selección múltiple,
  miniaturas y un botón para quitar cada una.
- **Antes de subir:** cada foto se reduce a 2000 px de lado mayor y se convierte a JPEG.
  Baja el peso y elimina los metadatos, incluida la ubicación GPS.
- **Detalle:** cuadrícula de fotos en el orden guardado; al tocar una se abre completa.
- **Historial:** etiqueta con la cantidad, p. ej. "3 fotos".

## Riesgos

- **Privacidad:** las fotos quedan en el bucket público, con enlaces que no caducan. Quien
  tenga el enlace puede verlas.
- **Orden de publicación:** primero la API. La API actual rechaza el campo `photos`.
