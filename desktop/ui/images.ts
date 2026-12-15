type ImagePart = {type: 'image'; source: {type: 'data'; value: string; mimeType: string}};
export async function encodeImage(image: File | string): Promise<ImagePart> {
  let blob: Blob;
  if (typeof image === 'string') {
    if (!/^\/api\/uploads\/[a-f0-9-]+\.(png|jpg|gif|webp)$/.test(image)) throw new Error('Invalid image link.');
    const response = await fetch(image);
    if (!response.ok) throw new Error('Cannot open the attached image.');
    blob = await response.blob();
  } else blob = image;
  if (!/^image\/(png|jpeg|gif|webp)$/.test(blob.type) || blob.size > 10 * 1024 * 1024)
    throw new Error('Choose a PNG, JPEG, GIF or WebP up to 10 MB.');
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () =>
      resolve({type: 'image', source: {type: 'data', value: String(reader.result).split(',')[1], mimeType: blob.type}});
    reader.onerror = () => reject(new Error('Cannot read image.'));
    reader.readAsDataURL(blob);
  });
}
