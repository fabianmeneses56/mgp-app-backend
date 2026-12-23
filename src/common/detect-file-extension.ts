/**
 * Extensión de un PDF, JPEG, PNG o WebP cuyo contenido coincide con el tipo
 * declarado; `null` si es de otro tipo o no coincide.
 */
export function detectFileExtension({
  buffer,
  mimetype,
}: Pick<Express.Multer.File, 'buffer' | 'mimetype'>) {
  switch (mimetype) {
    case 'application/pdf':
      if (buffer.subarray(0, 5).equals(Buffer.from('%PDF-'))) return 'pdf';
      break;
    case 'image/jpeg':
      if (buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex')))
        return 'jpg';
      break;
    case 'image/png':
      if (buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')))
        return 'png';
      break;
    case 'image/webp':
      if (
        buffer.subarray(0, 4).equals(Buffer.from('RIFF')) &&
        buffer.subarray(8, 12).equals(Buffer.from('WEBP'))
      )
        return 'webp';
  }
  return null;
}
